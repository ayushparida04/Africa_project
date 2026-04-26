import { createBrowserRouter } from 'react-router';
import Root from './Root';
import Login from './pages/Login';
import MapView from './pages/MapView';
import Dashboard from './pages/Dashboard';
import TrainingData from './pages/TrainingData';
import DataQuality from './pages/DataQuality';
import Pipeline from './pages/Pipeline';
import NotFound from './pages/NotFound';

export const router = createBrowserRouter([
  {
    path: '/',
    Component: Root,
    children: [
      { index: true, Component: Login },
      { path: 'login', Component: Login },
      { path: 'map', Component: MapView },
      { path: 'dashboard', Component: Dashboard },
      { path: 'dashboard/training-data', Component: TrainingData },
      { path: 'admin/data-quality', Component: DataQuality },
      { path: 'pipeline', Component: Pipeline },
      { path: '*', Component: NotFound },
    ],
  },
]);
