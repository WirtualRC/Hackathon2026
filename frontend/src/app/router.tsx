import { createBrowserRouter } from 'react-router';
import { AppLayout } from '../layout/AppLayout';
import { AdminLayout } from '../pages/admin/AdminLayout';
import { AnalyticsPage } from '../pages/Analytics';
import { DispatcherPage } from '../pages/Dispatcher';
import { IncidentsPage } from '../pages/Incidents';
import { LoginPage } from '../pages/Login';
import { RouteError } from '../pages/RouteError';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  { path: '/', element: <DispatcherPage />, errorElement: <RouteError /> },
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/incidents', element: <IncidentsPage /> },
      { path: '/analytics', element: <AnalyticsPage /> },
      { path: '/admin/*', element: <AdminLayout /> },
    ],
  },
]);
