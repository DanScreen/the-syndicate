import { api } from "@/api/client";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function expoProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId
  );
}

export class PushRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PushRegistrationError";
  }
}

export async function registerForPushNotifications(
  authToken: string,
  options: {
    /**
     * Never show the system permission prompt — only refresh the token when
     * permission is already granted. Used at launch; the prompt itself is
     * reserved for the explicit opt-in button in Account (App Review 4.5.4).
     */
    silent?: boolean;
  } = {}
): Promise<string | null> {
  if (!Device.isDevice) {
    return null;
  }

  // NotificationPermissionsStatus extends expo's PermissionResponse, whose
  // types don't resolve in this workspace — cast to the fields we use.
  type PermissionLike = { granted?: boolean; status?: string };
  const existing = (await Notifications.getPermissionsAsync()) as PermissionLike;
  let granted = existing.granted ?? existing.status === "granted";
  if (!granted && !options.silent) {
    const requested = (await Notifications.requestPermissionsAsync()) as PermissionLike;
    granted = requested.granted ?? requested.status === "granted";
  }
  if (!granted) {
    return null;
  }

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Tiki Acca",
      // eslint-disable-next-line import/namespace -- enum is re-exported via `export *`; the rule cannot follow it
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const projectId = expoProjectId();
  if (!projectId) {
    throw new PushRegistrationError(
      "EAS project ID missing — set EAS_PROJECT_ID in .env or run eas init"
    );
  }

  const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
  const token = tokenResponse.data;

  await api("/api/user/push-token", {
    method: "POST",
    token: authToken,
    body: JSON.stringify({
      token,
      platform: Platform.OS === "ios" ? "ios" : "android",
    }),
  });

  return token;
}

export async function unregisterPushNotifications(authToken: string | null) {
  if (!authToken) return;
  try {
    await api("/api/user/push-token", {
      method: "DELETE",
      token: authToken,
      body: JSON.stringify({}),
    });
  } catch {
    /* best effort */
  }
}

/**
 * Whether push is already authorised on this device — used to decide if the
 * "Enable push" button should show. Returns false on simulators (no push).
 */
export async function isPushEnabled(): Promise<boolean> {
  if (!Device.isDevice) {
    return false;
  }
  type PermissionLike = { granted?: boolean; status?: string };
  const existing = (await Notifications.getPermissionsAsync()) as PermissionLike;
  return existing.granted ?? existing.status === "granted";
}

export function addNotificationResponseListener(
  onNavigate: (groupId: string, screen?: string) => void
) {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as {
      groupId?: string;
      screen?: string;
    };
    if (data?.groupId) {
      onNavigate(data.groupId, data.screen);
    }
  });
}
