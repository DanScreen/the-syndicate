import { useAuth } from "@/auth/AuthProvider";
import { AppHeader } from "@/components/app-header";
import { AppTabBar } from "@/components/app-tab-bar";
import { colors } from "@/config";
import { consumePendingInviteCode } from "@/lib/pending-invite";
import {
  addNotificationResponseListener,
  registerForPushNotifications,
} from "@/notifications/register";
import { Stack, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";

export const unstable_settings = {
  initialRouteName: "home",
};

export default function MainLayout() {
  const { user, loading, token } = useAuth();
  const router = useRouter();
  const segments = useSegments() as string[];
  // Group screens draw their own compact header (see groups/[id]/_layout.tsx).
  const inGroup = segments.includes("groups");

  useEffect(() => {
    if (!token) return;
    // Silent: refreshes the push token only if permission is already granted.
    // The permission prompt lives behind the explicit button in Account.
    void registerForPushNotifications(token, { silent: true }).catch(() => {});
    const subscription = addNotificationResponseListener((groupId, screen) => {
      router.push(
        screen === "chat"
          ? `/(main)/groups/${groupId}/chat`
          : `/(main)/groups/${groupId}`
      );
    });
    return () => subscription.remove();
  }, [token, router]);

  useEffect(() => {
    if (!user) return;
    const pending = consumePendingInviteCode();
    if (pending) {
      router.replace(
        `/(main)/join-group?code=${encodeURIComponent(pending)}`
      );
    }
  }, [user, router]);

  if (loading || !user) {
    return <View style={styles.root} />;
  }

  return (
    <View style={styles.root}>
      {inGroup ? null : <AppHeader />}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: "none",
        }}
      >
        <Stack.Screen name="home" />
        <Stack.Screen name="performance" />
        <Stack.Screen name="leaderboards" />
        <Stack.Screen name="account" />
        <Stack.Screen name="create-group" />
        <Stack.Screen name="join-group" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="groups/[id]" />
      </Stack>
      <AppTabBar />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
});
