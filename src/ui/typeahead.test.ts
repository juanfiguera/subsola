import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NYC } from '../regions';
import type { CitySuggestion } from '../sources/suggest';
import {
  createTypeahead,
  enterPick,
  fieldText,
  matchedRanges,
  type TypeaheadView,
} from './suggestions';

const row = (line: string, extra: Partial<CitySuggestion> = {}): CitySuggestion => ({
  line,
  place: 'Manhattan',
  query: line,
  region: NYC,
  kind: 'street',
  ...extra,
});

const setup = ({
  instant = () => null,
  closest = () => [],
}: {
  instant?: (text: string) => CitySuggestion[] | null;
  closest?: (text: string) => CitySuggestion[];
} = {}) => {
  const views: TypeaheadView[] = [];
  const loading = vi.fn<(waiting: boolean) => void>();
  const answers = new Map<string, (rows: CitySuggestion[]) => void>();
  const ask = vi.fn(
    (text: string) =>
      new Promise<CitySuggestion[]>((resolve) => {
        answers.set(text, resolve);
      }),
  );
  const typeahead = createTypeahead({
    instant,
    ask,
    closest,
    render: (view) => views.push(view),
    loading,
    minChars: 3,
    debounceMs: 220,
    spinnerMs: 300,
  });
  return { typeahead, views, loading, answers, ask };
};

describe('createTypeahead', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows rows from memory on the keystroke itself, from one letter', () => {
    const { typeahead, views, ask } = setup({
      instant: (text) => [row(`${text.toUpperCase()}WAY`)],
    });
    typeahead.update('b');
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ kind: 'rows', source: 'instant', text: 'b' });
    // The network is still asked, later, but one letter is too short to send.
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks the network only after the pause, and keeps memory rows until then', async () => {
    const { typeahead, views, ask, answers } = setup({ instant: () => [row('BROADWAY')] });
    typeahead.update('broa');
    await vi.advanceTimersByTimeAsync(219);
    expect(ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ask).toHaveBeenCalledOnce();
    answers.get('broa')!([row('233 BROADWAY', { kind: 'address' }), row('BROADWAY')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(views.map((view) => view.kind === 'rows' && view.source)).toEqual(['instant', 'async']);
  });

  it('draws nothing again when the network confirms the rows memory showed', async () => {
    const { typeahead, views, answers } = setup({ instant: () => [row('BROADWAY')] });
    typeahead.update('broadway');
    await vi.advanceTimersByTimeAsync(220);
    answers.get('broadway')!([row('BROADWAY')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(views).toHaveLength(1);
  });

  it('never blanks the list between keystrokes', async () => {
    // Memory isn't loaded: rows come only from the network.
    const { typeahead, views, answers } = setup();
    typeahead.update('233');
    await vi.advanceTimersByTimeAsync(220);
    answers.get('233')!([row('233 BROADWAY')]);
    await vi.advanceTimersByTimeAsync(0);
    typeahead.update('233 b');
    typeahead.update('233 br');
    await vi.advanceTimersByTimeAsync(100);
    // Still only the first answer drawn: nothing empty in between.
    expect(views).toEqual([expect.objectContaining({ kind: 'rows', text: '233' })]);
    await vi.advanceTimersByTimeAsync(120);
    answers.get('233 br')!([row('233 BROADWAY')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(views.every((view) => view.kind === 'rows')).toBe(true);
  });

  it('drops a network answer to older text, even one that arrives last', async () => {
    const { typeahead, views, answers } = setup();
    typeahead.update('233');
    await vi.advanceTimersByTimeAsync(220);
    typeahead.update('233 w');
    await vi.advanceTimersByTimeAsync(220);
    answers.get('233 w')!([row('233 W 77 ST')]);
    answers.get('233')!([row('233 BROADWAY')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(views).toEqual([expect.objectContaining({ kind: 'rows', text: '233 w' })]);
  });

  it('keeps memory rows when the network has nothing to add', async () => {
    const { typeahead, views, answers } = setup({ instant: () => [row('BROADWAY')] });
    typeahead.update('broadway');
    await vi.advanceTimersByTimeAsync(220);
    answers.get('broadway')!([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(views.map((view) => view.kind)).toEqual(['rows']);
  });

  it('says so, with the closest spellings, only when both paths are empty', async () => {
    const { typeahead, views, answers } = setup({
      instant: () => [],
      closest: () => [row('UNION SQ W', { typo: true })],
    });
    typeahead.update('unn sq');
    expect(views).toEqual([]);
    await vi.advanceTimersByTimeAsync(220);
    answers.get('unn sq')!([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(views).toEqual([
      { kind: 'miss', text: 'unn sq', closest: [row('UNION SQ W', { typo: true })] },
    ]);
    expect(typeahead.found()).toEqual({ instantRows: false, typoRows: true });
  });

  it('closes rather than misses on a letter or two before memory is loaded', () => {
    const { typeahead, views } = setup();
    typeahead.update('br');
    expect(views).toEqual([{ kind: 'closed' }]);
  });

  it('shows a quiet spinner only past 300 ms of waiting', async () => {
    const { typeahead, loading, answers } = setup();
    typeahead.update('233 b');
    await vi.advanceTimersByTimeAsync(299);
    expect(loading).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(loading).toHaveBeenLastCalledWith(true);
    answers.get('233 b')!([row('233 BROADWAY')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(loading).toHaveBeenLastCalledWith(false);
  });

  it('never spins when memory answered', async () => {
    const { typeahead, loading } = setup({ instant: () => [row('BROADWAY')] });
    typeahead.update('broadway');
    await vi.advanceTimersByTimeAsync(1000);
    expect(loading).not.toHaveBeenCalled();
  });

  it('shows the start view for an empty box', () => {
    const { typeahead, views } = setup();
    typeahead.update('  ');
    expect(views).toEqual([{ kind: 'start' }]);
  });

  it('answers from memory once it loads, for the same text', () => {
    let rows: CitySuggestion[] | null = null;
    const { typeahead, views } = setup({ instant: () => rows });
    typeahead.update('broadway');
    expect(views).toEqual([]);
    rows = [row('BROADWAY')];
    typeahead.refresh();
    expect(views).toEqual([expect.objectContaining({ kind: 'rows', source: 'instant' })]);
  });
});

describe('enterPick', () => {
  const rows = (confident: boolean): TypeaheadView => ({
    kind: 'rows',
    rows: [row('BROADWAY', { confident }), row('E BROADWAY', { confident })],
    text: 'broadway',
    source: 'instant',
  });

  it('takes the highlighted row', () => {
    expect(enterPick(rows(false), 1)).toBe(1);
  });

  it('takes the top row with none highlighted only when it is a clean match', () => {
    expect(enterPick(rows(true), -1)).toBe(0);
    expect(enterPick(rows(false), -1)).toBeNull();
  });

  it('leaves a miss or a closed list to the free-text search', () => {
    expect(
      enterPick({ kind: 'miss', text: 'x', closest: [row('X', { confident: true })] }, -1),
    ).toBeNull();
    expect(enterPick({ kind: 'closed' }, -1)).toBeNull();
  });
});

describe('fieldText', () => {
  it('copies the highlighted row into the box, and gives back what was typed on the box', () => {
    const rows = [row('W 4 ST'), row('UNION SQ W'), row('Times Square', { kind: 'place' })];
    expect(fieldText(rows, 0, 'w 4')).toBe('W 4th St');
    expect(fieldText(rows, 2, 'w 4')).toBe('Times Square');
    expect(fieldText(rows, -1, 'w 4')).toBe('w 4');
  });
});

describe('matchedRanges', () => {
  it('bolds a typed prefix as one run', () => {
    expect(matchedRanges('233 Broadway', '233 broad')).toEqual([[0, 9]]);
  });

  it('bolds word by word, in any order', () => {
    const line = 'Union Sq W';
    expect(matchedRanges(line, 'sq w union')).toEqual([
      [0, 5],
      [6, 8],
      [9, 10],
    ]);
    expect(matchedRanges('233 Broadway', 'broadway 23')).toEqual([
      [0, 2],
      [4, 12],
    ]);
  });

  it("bolds nothing that wasn't typed", () => {
    expect(matchedRanges('Broadway', 'xyz')).toEqual([]);
    expect(matchedRanges('Broadway', '')).toEqual([]);
  });
});
