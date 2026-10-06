import { createBrowserRouter } from 'react-router';
import { AppLayout } from '../layout/AppLayout';
import { LoginPage } from '../pages/Login';
import { RouteError } from '../pages/RouteError';

// Pages are code-split: three.js / ECharts load only where they are used.
export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    path: '/',
    errorElement: <RouteError />,
    lazy: async () => ({ Component: (await import('../pages/Dispatcher')).DispatcherPage }),
  },
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/incidents',
        lazy: async () => ({ Component: (await import('../pages/Incidents')).IncidentsPage }),
      },
      {
        path: '/analytics',
        lazy: async () => ({ Component: (await import('../pages/Analytics')).AnalyticsPage }),
      },
      {
        path: '/admin/*',
        lazy: async () => ({ Component: (await import('../pages/admin/AdminLayout')).AdminLayout }),
      },
    ],
  },
]);
