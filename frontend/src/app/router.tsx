import { createBrowserRouter } from 'react-router';
import { AppLayout } from '../layout/AppLayout';
import { LoginPage } from '../pages/Login';
import { RouteError } from '../pages/RouteError';
import { ProtectedRoute } from './ProtectedRoute';
import { ROUTE_ROLES } from './roles';

// Pages are code-split: three.js / ECharts load only where they are used.
export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/',
        lazy: async () => ({ Component: (await import('../pages/Dispatcher')).DispatcherPage }),
      },
      {
        element: <AppLayout />,
        children: [
          {
            path: '/incidents',
            lazy: async () => ({ Component: (await import('../pages/Incidents')).IncidentsPage }),
          },
          {
            element: <ProtectedRoute roles={ROUTE_ROLES['/analytics']} />,
            children: [
              {
                path: '/analytics',
                lazy: async () => ({
                  Component: (await import('../pages/Analytics')).AnalyticsPage,
                }),
              },
            ],
          },
          {
            element: <ProtectedRoute roles={ROUTE_ROLES['/admin']} />,
            children: [
              {
                path: '/admin/*',
                lazy: async () => ({
                  Component: (await import('../pages/admin/AdminLayout')).AdminLayout,
                }),
              },
            ],
          },
        ],
      },
    ],
  },
]);
