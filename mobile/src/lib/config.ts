import { Platform } from 'react-native';

// When running with Expo Go, Android emulator uses 10.0.2.2 for localhost.
// iOS simulator uses localhost. Physical devices need the machine's LAN IP.
// Update API_HOST to your machine's LAN IP for testing on physical devices.
const DEV_HOST = Platform.select({
  android: '10.0.2.2',
  default: 'localhost',
});

export const API_BASE = __DEV__
  ? `http://${DEV_HOST}:8000/api`
  : 'https://your-production-api.com/api';
