import type { CitySuggestion, SuggestionKind } from '../sources/suggest';
import type { RecentSearches } from './recentSearches';
import {
  createTypeahead,
  enterPick,
  fieldText,
  lineOf,
  matchedRanges,
  moveHighlight,
  placeOf,
  type TypeaheadView,
} from './suggestions';

/**
 * The type-ahead's list under the search box, as an ARIA combobox: the input owns a listbox,
 * Up and Down move through it and copy the row into the box, Enter picks the highlighted row
 * (or the top row when it's a clean match, or searches the typed text as before), Escape and
 * leaving the box close it. When to show what is decided in src/ui/suggestions.ts.
 */

const SVG = 'http://www.w3.org/2000/svg';

// One small line drawing per kind, in the search box's own icon style (16 px, stroked).
const ICON_PATHS: Record<SuggestionKind, string[]> = {
  // A map pin.
  address: [
    'M8 14.2s4.5-4.3 4.5-7.7a4.5 4.5 0 0 0-9 0c0 3.4 4.5 7.7 4.5 7.7z',
    'M8 7.9a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8z',
  ],
  // A street between its curbs, with the center line.
  street: ['M4.5 1.8 3 14.2', 'M11.5 1.8 13 14.2', 'M8 2.5v2', 'M8 7v2', 'M8 11.5v2'],
  // Two streets crossing.
  corner: ['M5.5 1.8v12.4', 'M10.5 1.8v12.4', 'M1.8 5.5h12.4', 'M1.8 10.5h12.4'],
  // A flag on its pole.
  place: ['M4 14.2V2', 'M4 2.6h8l-1.8 2.7L12 8H4'],
};

const KIND_WORD: Record<SuggestionKind, string> = {
  address: 'address',
  street: 'street',
  corner: 'corner',
  place: 'place',
};

const icon = (paths: string[]) => {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('suggestion-icon');
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
};

/**
 * A row of the list: a suggestion to pick, the action that clears recent searches, or Use my
 * location, first in an empty box.
 */
type Option = { row: CitySuggestion } | { clear: true } | { locate: true };

// The crosshair of the location button in the box (index.html), at the rows' icon size.
const LOCATE_ICON = [
  'M8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z',
  'M8 6.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z',
  'M8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15',
];

export interface SearchBox {
  /** Draws again from memory, for after street lists or the samples have loaded. */
  refresh: () => void;
  /** Whether the text last typed had rows from memory, and from typo matching. */
  found: () => { instantRows: boolean; typoRows: boolean };
}

export const attachSuggestions = ({
  form,
  input,
  instant,
  ask,
  closest,
  samples,
  recents,
  limit,
  cities,
  canLocate,
  onIntent,
  onPick,
  onLocate,
  onLatency,
  onMissLeft,
}: {
  form: HTMLFormElement;
  input: HTMLInputElement;
  /** Rows from memory for the keystroke just typed, or null when the lists aren't loaded. */
  instant: (text: string, limit: number) => CitySuggestion[] | null;
  ask: (text: string, signal: AbortSignal, limit: number) => Promise<CitySuggestion[]>;
  /** The nearest spellings, for when nothing matched. */
  closest: (text: string) => CitySuggestion[];
  /** Streets to try in an empty box, once their lists are loaded. */
  samples: () => CitySuggestion[];
  recents: RecentSearches;
  /** Rows shown at most: fewer on a phone, where the keyboard takes half the screen. */
  limit: () => number;
  /** The covered cities' names, for the miss message and the empty box. */
  cities: string[];
  /** Whether the browser can be asked for a position here, for the Use my location row. */
  canLocate: () => boolean;
  /** The box is about to be used: load what typing will need. */
  onIntent: () => void;
  onPick: (row: CitySuggestion) => void;
  /** Use my location was picked: the box has let go, and the page asks the browser. */
  onLocate: () => void;
  /** Keystroke to rows on screen, once per kind of answer each time the box is used. */
  onLatency: (ms: number, source: 'instant' | 'async') => void;
  /** The box was left with nothing found for `text`; Enter's own miss is counted by the search. */
  onMissLeft: (text: string) => void;
}): SearchBox => {
  const panel = document.createElement('div');
  panel.className = 'suggestions';
  panel.hidden = true;
  // A heading for the eye; the listbox's own label says the same to a screen reader.
  const heading = document.createElement('p');
  heading.className = 'suggestions-heading';
  heading.setAttribute('aria-hidden', 'true');
  const message = document.createElement('p');
  message.className = 'suggestions-message';
  message.setAttribute('aria-hidden', 'true');
  const list = document.createElement('ul');
  list.id = 'search-suggestions';
  list.setAttribute('role', 'listbox');
  const note = document.createElement('p');
  note.className = 'suggestions-note';
  panel.append(heading, message, list, note);
  // Says how many rows came, for screen readers; the list itself isn't announced on its own.
  const status = document.createElement('span');
  status.className = 'suggestions-status';
  status.setAttribute('role', 'status');
  form.append(panel, status);

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');

  const count = cities.length;
  const cityList = `${cities.slice(0, -1).join(', ')} and ${cities.at(-1)}`;
  const missText = `No street by that name in the ${count} cities`;

  let options: Option[] = [];
  let highlighted = -1;
  // What the person typed, kept apart from what the arrows copy into the box.
  let typed = input.value;
  // When the keystroke now being answered happened, until its rows are on screen.
  let typedAt: number | null = null;
  const reported = new Set<'instant' | 'async'>();
  // Enter searched the text itself, so leaving the box isn't a give-up.
  let submitted = false;

  const optionId = (i: number) => `search-suggestion-${i}`;
  // The rows, without the heading that can sit among them.
  const optionElements = () => Array.from(list.querySelectorAll('[role="option"]'));
  const rowsOf = () => options.map((option) => ('row' in option ? option.row : null));

  const setHighlight = (next: number, copy: boolean) => {
    highlighted = next;
    optionElements().forEach((option, i) =>
      option.setAttribute('aria-selected', String(i === next)),
    );
    if (next < 0) input.removeAttribute('aria-activedescendant');
    else {
      input.setAttribute('aria-activedescendant', optionId(next));
      optionElements()[next]?.scrollIntoView({ block: 'nearest' });
    }
    if (!copy) return;
    const rows = rowsOf();
    input.value = rows[next] ? fieldText(rows as CitySuggestion[], next, typed) : typed;
  };

  const close = () => {
    options = [];
    panel.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    form.classList.remove('searching');
    setHighlight(-1, false);
  };

  const rowOption = (row: CitySuggestion, i: number, bold: string) => {
    const option = document.createElement('li');
    option.id = optionId(i);
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    const kind = row.kind ?? 'address';
    const line = lineOf(row);
    const text = document.createElement('span');
    text.className = 'suggestion-line';
    // Built from text nodes: the rows are what a city's server sent, never trusted as markup.
    let at = 0;
    for (const [start, end] of bold ? matchedRanges(line, bold) : []) {
      text.append(line.slice(at, start));
      const strong = document.createElement('strong');
      strong.textContent = line.slice(start, end);
      text.append(strong);
      at = end;
    }
    text.append(line.slice(at));
    const place = document.createElement('span');
    place.className = 'suggestion-place';
    place.textContent = placeOf(row);
    // The icon is for the eye; a screen reader hears the kind in words.
    const said = document.createElement('span');
    said.className = 'suggestions-status';
    said.textContent = `, ${KIND_WORD[kind]}, `;
    option.append(icon(ICON_PATHS[kind]), text, said, place);
    return option;
  };

  const clearOption = (i: number) => {
    const option = document.createElement('li');
    option.id = optionId(i);
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.className = 'suggestion-action';
    option.textContent = 'Clear recent searches';
    return option;
  };

  const locateOption = (i: number) => {
    const option = document.createElement('li');
    option.id = optionId(i);
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.className = 'suggestion-locate';
    const text = document.createElement('span');
    text.className = 'suggestion-line';
    text.textContent = 'Use my location';
    const said = document.createElement('span');
    said.className = 'suggestions-status';
    said.textContent = ', ';
    const place = document.createElement('span');
    place.className = 'suggestion-place';
    place.textContent = "Open the street you're on";
    option.append(icon(LOCATE_ICON), text, said, place);
    return option;
  };

  // The list's title when it follows Use my location, so the row doesn't read as a recent one.
  const innerHeading = (title: string) => {
    const item = document.createElement('li');
    item.setAttribute('role', 'presentation');
    item.setAttribute('aria-hidden', 'true');
    item.className = 'suggestions-heading';
    item.textContent = title;
    return item;
  };

  const draw = (
    next: Option[],
    {
      label,
      title = '',
      said,
      bold = '',
      miss = false,
      cityNote = false,
    }: {
      label: string;
      title?: string;
      said: string;
      bold?: string;
      miss?: boolean;
      cityNote?: boolean;
    },
  ) => {
    // An answer that comes after the box was left would open a list nobody is looking at.
    if (document.activeElement !== input) return close();
    options = next;
    list.setAttribute('aria-label', label);
    const leadsWithLocate = next[0] !== undefined && 'locate' in next[0];
    heading.textContent = leadsWithLocate ? '' : title;
    heading.hidden = leadsWithLocate || !title;
    message.textContent = miss ? missText : '';
    message.hidden = !miss;
    note.textContent = cityNote ? `Subsola covers ${cityList}.` : '';
    note.hidden = !cityNote;
    const items = next.map((option, i) =>
      'row' in option
        ? rowOption(option.row, i, bold)
        : 'locate' in option
          ? locateOption(i)
          : clearOption(i),
    );
    if (leadsWithLocate && title && items.length > 1) items.splice(1, 0, innerHeading(title));
    list.replaceChildren(...items);
    list.hidden = !next.length;
    panel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    setHighlight(-1, false);
    status.textContent = said;
  };

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const drawStart = () => {
    const lead: Option[] = canLocate() ? [{ locate: true }] : [];
    const said = (count: string) =>
      [lead.length ? 'Use my location' : '', count].filter(Boolean).join(', then ');
    const recent = recents.list();
    if (recent.length)
      return draw([...lead, ...recent.map((row) => ({ row })), { clear: true }], {
        label: 'Recent searches',
        title: 'Recent',
        said: said(plural(recent.length, 'recent search', 'recent searches')),
      });
    const tries = samples();
    draw([...lead, ...tries.map((row) => ({ row }))], {
      label: 'Streets to try',
      title: tries.length ? 'Try a street' : '',
      said: said(tries.length ? plural(tries.length, 'street to try', 'streets to try') : ''),
      cityNote: true,
    });
  };

  const measure = (source: 'instant' | 'async') => {
    if (typedAt === null) return;
    const from = typedAt;
    typedAt = null;
    if (reported.has(source)) return;
    reported.add(source);
    // After the frame that draws the rows: a task queued from requestAnimationFrame runs once
    // that frame is painted.
    requestAnimationFrame(() => setTimeout(() => onLatency(performance.now() - from, source)));
  };

  const render = (view: TypeaheadView) => {
    if (view.kind === 'closed') return close();
    if (view.kind === 'start') return drawStart();
    if (view.kind === 'miss') {
      const near = view.closest.slice(0, 3);
      return draw(
        near.map((row) => ({ row })),
        {
          label: 'Closest matches',
          said: `${missText}.${near.length ? ` ${plural(near.length, 'close match', 'close matches')}.` : ''}`,
          bold: view.text,
          miss: true,
          cityNote: true,
        },
      );
    }
    // Rows that land while the arrows are on a row would pull it from under the person; what
    // they're on is still a good answer, so it stays until they type again.
    if (highlighted >= 0) return;
    const rows = view.rows.slice(0, limit());
    draw(
      rows.map((row) => ({ row })),
      {
        label: 'Suggestions',
        said: plural(rows.length, 'suggestion', 'suggestions'),
        bold: view.text,
      },
    );
    measure(view.source);
  };

  const typeahead = createTypeahead({
    instant: (text) => instant(text, limit()),
    ask: (text, signal) => ask(text, signal, limit()),
    closest,
    render,
    // Quiet: a slow network shows a small mark in the box, never an empty list.
    loading: (waiting) => form.classList.toggle('searching', waiting),
  });

  const pick = (row: CitySuggestion) => {
    input.value = lineOf(row);
    typed = input.value;
    typeahead.cancel();
    close();
    // Nowhere was found, so there is nothing to search again.
    if (!row.uncovered) recents.add(row);
    onPick(row);
  };

  const activate = (i: number) => {
    const option = options[i];
    if (!option) return;
    if ('row' in option) return pick(option.row);
    if ('locate' in option) {
      typeahead.cancel();
      close();
      input.blur();
      return onLocate();
    }
    recents.clear();
    drawStart();
    status.textContent = 'Recent searches cleared';
  };

  const intent = () => onIntent();
  input.addEventListener('pointerdown', intent);
  input.addEventListener('focus', () => {
    intent();
    reported.clear();
    submitted = false;
    typed = input.value;
    typeahead.update(input.value);
  });

  input.addEventListener('input', (event) => {
    typed = input.value;
    typedAt = event.timeStamp;
    // Typing again lets new rows in, even over a row the arrows were on.
    highlighted = -1;
    typeahead.update(input.value);
  });
  // A fast typist can start before the app's script runs; those keystrokes fired no input event
  // anyone heard, so look up whatever is already in the box.
  if (input.value && document.activeElement === input) typeahead.update(input.value);

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (panel.hidden || !options.length) return;
      event.preventDefault();
      setHighlight(moveHighlight(highlighted, event.key, options.length), true);
      return;
    }
    if (event.key === 'Enter') {
      const at = panel.hidden ? null : enterPick(typeahead.view(), highlighted);
      if (at === null) {
        // The form searches the typed text; a late answer mustn't open a list over that, or
        // over the card that says what the search found.
        submitted = true;
        typeahead.cancel();
        close();
        return;
      }
      event.preventDefault();
      activate(at);
      return;
    }
    if (event.key === 'Escape' && !panel.hidden) {
      // Only the list closes; the page's own Escape (leave the box) waits for a second press.
      event.preventDefault();
      event.stopPropagation();
      input.value = typed;
      typeahead.cancel();
      close();
    }
  });

  input.addEventListener('blur', () => {
    const view = typeahead.view();
    if (view.kind === 'miss' && !submitted) onMissLeft(view.text);
    typeahead.cancel();
    close();
  });

  // Keeps the focus in the box through a click or tap on a row, so blur doesn't close the list
  // before the click lands.
  panel.addEventListener('pointerdown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const option = (event.target as Element).closest('[role="option"]');
    if (option) activate(optionElements().indexOf(option));
  });

  form.addEventListener('submit', () => {
    submitted = true;
    typeahead.cancel();
    close();
  });

  return {
    refresh: () => {
      if (document.activeElement !== input) return;
      if (typeahead.view().kind === 'start' || (!input.value.trim() && panel.hidden))
        return drawStart();
      typeahead.refresh();
    },
    found: typeahead.found,
  };
};
