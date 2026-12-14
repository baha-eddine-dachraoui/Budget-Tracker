import { feedback } from '@infra/feedback/feedbackEngine';
import { useTheme } from '@ui/theme/ThemeProvider';
import { PALETTE } from '@ui/theme/tokens';
import { Tabs } from 'expo-router';
import {
  BarChart3,
  Bell,
  FolderKanban,
  Settings,
  Wallet,
} from 'lucide-react-native';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function LuminousTabIcon({
  focused,
  children,
}: {
  focused: boolean;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.iconWrap, focused && styles.iconWrapFocused]}>
      {focused ? <View style={styles.activeDot} /> : null}
      {children}
    </View>
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          feedback.select();
        },
      }}
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        tabBarStyle: {
          backgroundColor: '#0E100E',
          borderTopColor: 'rgba(93, 214, 44, 0.16)',
          borderTopWidth: 1,
          height: 66 + Math.max(insets.bottom, 12),
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 12),
        },
        tabBarActiveTintColor: theme.colors.accent.primary,
        tabBarInactiveTintColor: theme.colors.text.muted,
        tabBarLabelStyle: {
          fontFamily: theme.fontSemiBold,
          fontSize: 11,
          marginTop: 4,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.home'),
          tabBarIcon: ({ color, focused }) => (
            <LuminousTabIcon focused={focused}>
              <Wallet size={21} color={color} strokeWidth={focused ? 2.4 : 1.9} />
            </LuminousTabIcon>
          ),
        }}
      />
      <Tabs.Screen
        name="projects"
        options={{
          title: t('tabs.projects'),
          tabBarIcon: ({ color, focused }) => (
            <LuminousTabIcon focused={focused}>
              <FolderKanban
                size={21}
                color={color}
                strokeWidth={focused ? 2.4 : 1.9}
              />
            </LuminousTabIcon>
          ),
        }}
      />
      <Tabs.Screen
        name="analytics"
        options={{
          title: t('tabs.analytics'),
          tabBarIcon: ({ color, focused }) => (
            <LuminousTabIcon focused={focused}>
              <BarChart3
                size={21}
                color={color}
                strokeWidth={focused ? 2.4 : 1.9}
              />
            </LuminousTabIcon>
          ),
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: t('tabs.alerts'),
          tabBarIcon: ({ color, focused }) => (
            <LuminousTabIcon focused={focused}>
              <Bell size={21} color={color} strokeWidth={focused ? 2.4 : 1.9} />
            </LuminousTabIcon>
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('tabs.settings'),
          tabBarIcon: ({ color, focused }) => (
            <LuminousTabIcon focused={focused}>
              <Settings
                size={21}
                color={color}
                strokeWidth={focused ? 2.4 : 1.9}
              />
            </LuminousTabIcon>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    width: 46,
    height: 32,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapFocused: {
    backgroundColor: 'rgba(93, 214, 44, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(93, 214, 44, 0.34)',
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
  },
  activeDot: {
    position: 'absolute',
    top: -6,
    width: 18,
    height: 2.5,
    borderRadius: 999,
    backgroundColor: PALETTE.neonGreen,
  },
});
