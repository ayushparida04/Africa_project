import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { colors } from '../lib/theme';
import { loadAuth, getAuth, type AuthUser } from '../lib/auth';

import LoginScreen from '../screens/LoginScreen';
import DashboardScreen from '../screens/DashboardScreen';
import MapViewScreen from '../screens/MapViewScreen';
import PipelineScreen from '../screens/PipelineScreen';
import TrainingDataScreen from '../screens/TrainingDataScreen';

export type RootStackParamList = {
  Login: undefined;
  AdminTabs: undefined;
  FieldWorkerTabs: undefined;
  PipelineTabs: undefined;
};

export type AdminTabParamList = {
  Dashboard: undefined;
  TrainingData: undefined;
};

export type FieldWorkerTabParamList = {
  MapView: undefined;
};

export type PipelineTabParamList = {
  Pipeline: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const AdminTab = createBottomTabNavigator<AdminTabParamList>();
const FieldTab = createBottomTabNavigator<FieldWorkerTabParamList>();
const PipelineTab = createBottomTabNavigator<PipelineTabParamList>();

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    primary: colors.accent,
  },
};

function AdminTabNavigator() {
  return (
    <AdminTab.Navigator
      screenOptions={{
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        headerShown: false,
      }}
    >
      <AdminTab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ tabBarLabel: 'Overview', tabBarIcon: () => null }}
      />
      <AdminTab.Screen
        name="TrainingData"
        component={TrainingDataScreen}
        options={{ tabBarLabel: 'Training Data', tabBarIcon: () => null }}
      />
    </AdminTab.Navigator>
  );
}

function FieldWorkerTabNavigator() {
  return (
    <FieldTab.Navigator
      screenOptions={{
        tabBarStyle: { display: 'none' },
        headerShown: false,
      }}
    >
      <FieldTab.Screen name="MapView" component={MapViewScreen} />
    </FieldTab.Navigator>
  );
}

function PipelineTabNavigator() {
  return (
    <PipelineTab.Navigator
      screenOptions={{
        tabBarStyle: { display: 'none' },
        headerShown: false,
      }}
    >
      <PipelineTab.Screen name="Pipeline" component={PipelineScreen} />
    </PipelineTab.Navigator>
  );
}

export default function AppNavigator() {
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState<AuthUser | null>(null);

  useEffect(() => {
    loadAuth().then((user) => {
      setAuth(user);
      setLoading(false);
    });
  }, []);

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  const initialRoute = auth ? getInitialRoute(auth) : 'Login';

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator
        initialRouteName={initialRoute}
        screenOptions={{ headerShown: false, animation: 'fade' }}
      >
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="AdminTabs" component={AdminTabNavigator} />
        <Stack.Screen name="FieldWorkerTabs" component={FieldWorkerTabNavigator} />
        <Stack.Screen name="PipelineTabs" component={PipelineTabNavigator} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function getInitialRoute(auth: AuthUser): keyof RootStackParamList {
  switch (auth.role) {
    case 'admin':
      return 'AdminTabs';
    case 'field_worker':
      return 'FieldWorkerTabs';
    case 'pipeline_operator':
      return 'PipelineTabs';
    default:
      return 'Login';
  }
}
