import { handleDataRequest } from '../../server/dataProxy';

export const onRequestGet = ({ request }: { request: Request }) =>
  handleDataRequest(new URL(request.url).pathname.replace(/^\/data\//, ''), (input, init) =>
    fetch(input, init),
  );
