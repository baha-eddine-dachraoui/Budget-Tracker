import { DEFERRED_THRESHOLD_ALERT_ID } from '@domain/alerts/alertPlanner';
import type {
  NotificationDriverPort,
  NotificationTriggerSpec,
} from '@domain/ports';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const ANDROID_CHANNEL_ID = 'bd-tracker-alerts';

export class ExpoNotificationDriver implements NotificationDriverPort {
  private configured = false;

  async ensureConfigured(): Promise<void> {
    if (this.configured) return;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'BD Tracker Alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 100, 200],
        lightColor: '#5DD62C',
      });
    }
    this.configured = true;
  }

  private async hasPermission(): Promise<boolean> {
    try {
      const { status } = await Notifications.getPermissionsAsync();
      return status === 'granted';
    } catch {
      return false;
    }
  }

  async requestPermissions(): Promise<boolean> {
    await this.ensureConfigured();
    try {
      const { status: existing } = await Notifications.getPermissionsAsync();
      if (existing === 'granted') return true;
      const { status } = await Notifications.requestPermissionsAsync();
      return status === 'granted';
    } catch {
      return false;
    }
  }

  async syncRepeatingTriggers(triggers: NotificationTriggerSpec[]): Promise<void> {
    await this.ensureConfigured();
    if (!(await this.hasPermission())) return;
    try {
      // Cancel only existing repeating triggers; never wipe an active deferred_threshold_alert
      const existing = await Notifications.getAllScheduledNotificationsAsync();
      for (const req of existing) {
        if (req.identifier !== DEFERRED_THRESHOLD_ALERT_ID) {
          await Notifications.cancelScheduledNotificationAsync(req.identifier);
        }
      }

      for (const spec of triggers) {
        const triggerInput = this.toExpoTrigger(spec.schedule);
        if (!triggerInput) continue;
        await Notifications.scheduleNotificationAsync({
          identifier: spec.id,
          content: {
            title: spec.title,
            body: spec.body,
            data: spec.data,
          },
          trigger: triggerInput,
        });
      }
    } catch {
      // Never block financial operations on OS notification scheduling errors
    }
  }

  async fireImmediateAlert(alert: {
    title: string;
    body: string;
    data?: Record<string, string>;
  }): Promise<void> {
    await this.ensureConfigured();
    if (!(await this.hasPermission())) return;
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: alert.title,
          body: alert.body,
          data: alert.data ?? {},
        },
        trigger: null,
      });
    } catch {
      // Never block financial operations on OS notification scheduling errors
    }
  }

  async scheduleDeferredThresholdAlert(trigger: NotificationTriggerSpec): Promise<void> {
    await this.ensureConfigured();
    if (!(await this.hasPermission())) return;
    try {
      await Notifications.cancelScheduledNotificationAsync(DEFERRED_THRESHOLD_ALERT_ID);
      if (trigger.schedule.type !== 'date') return;

      await Notifications.scheduleNotificationAsync({
        identifier: DEFERRED_THRESHOLD_ALERT_ID,
        content: {
          title: trigger.title,
          body: trigger.body,
          data: trigger.data,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(trigger.schedule.timestampMs),
          channelId: Platform.OS === 'android' ? ANDROID_CHANNEL_ID : undefined,
        },
      });
    } catch {
      // Never block financial operations on OS notification scheduling errors
    }
  }

  async cancelDeferredThresholdAlert(): Promise<void> {
    try {
      await Notifications.cancelScheduledNotificationAsync(DEFERRED_THRESHOLD_ALERT_ID);
    } catch {
      // Non-fatal
    }
  }

  async getPendingCount(): Promise<number> {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      return scheduled.length;
    } catch {
      return 0;
    }
  }

  private toExpoTrigger(
    schedule: NotificationTriggerSpec['schedule']
  ): Notifications.NotificationTriggerInput | null {
    const channelId = Platform.OS === 'android' ? ANDROID_CHANNEL_ID : undefined;
    switch (schedule.type) {
      case 'daily':
        return {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: schedule.hour,
          minute: schedule.minute,
          channelId,
        };
      case 'weekly': {
        // Expo Notifications weekday: 1 = Sunday .. 7 = Saturday; our domain uses ISO 1 = Mon .. 7 = Sun
        const expoWeekday = schedule.weekday === 7 ? 1 : schedule.weekday + 1;
        return {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: expoWeekday,
          hour: schedule.hour,
          minute: schedule.minute,
          channelId,
        };
      }
      case 'monthly':
        return {
          type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
          day: schedule.day,
          hour: schedule.hour,
          minute: schedule.minute,
          channelId,
        };
      case 'yearly':
        return {
          type: Notifications.SchedulableTriggerInputTypes.YEARLY,
          month: schedule.month - 1, // 0-indexed in Expo yearly trigger
          day: schedule.day,
          hour: schedule.hour,
          minute: schedule.minute,
          channelId,
        };
      case 'date':
        return {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(schedule.timestampMs),
          channelId,
        };
    }
  }
}
