import { QueryClient } from '@tanstack/react-query';

/** Single client: stores outside React (e.g. scene invalidation) import it directly. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 1 },
  },
});
