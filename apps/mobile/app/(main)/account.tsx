import { ApiError, api } from "@/api/client";
import { useApiFetcher } from "@/api/use-api-fetcher";
import { useAuth } from "@/auth/AuthProvider";
import { Avatar } from "@/components/avatar";
import { useBlockedMembers, useLeaderboardVisibility } from "@tiki-acca/client";
import { Button, Card, ErrorText, Field, Title } from "@/components/ui";
import { colors, WEB_URL } from "@/config";
import { copy } from "@tiki-acca/shared";
import {
  NOTIFICATION_PREFERENCE_SECTIONS,
  type AvatarResponse,
  type NotificationPreferences,
} from "@tiki-acca/shared";
import type { ImagePickerResult } from "expo-image-picker";
import {
  isPushEnabled,
  registerForPushNotifications,
} from "@/notifications/register";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

let cachedPrefs: { token: string; data: NotificationPreferences } | null = null;

function NotificationsSkeleton() {
  return (
    <View style={styles.notificationsBlock}>
      <View style={[styles.skeletonCard, { height: 128 }]} />
      <Text style={styles.sectionTitle}>Email</Text>
      <View style={styles.skeletonRow} />
      <View style={styles.skeletonRow} />
      <View style={styles.skeletonRow} />
      <Text style={styles.sectionTitle}>Push</Text>
      <View style={styles.skeletonRow} />
      <View style={styles.skeletonRow} />
      <View style={styles.skeletonRow} />
      <View style={styles.skeletonRow} />
    </View>
  );
}

export default function AccountScreen() {
  const { token, user, signOut } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(() =>
    token && cachedPrefs?.token === token ? cachedPrefs.data : null
  );
  const [loading, setLoading] = useState(!prefs);
  const [error, setError] = useState("");
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  // null = still checking; hides the enable button once push is authorised.
  const [pushEnabled, setPushEnabled] = useState<boolean | null>(null);
  const fetcher = useApiFetcher();
  const { blocked, error: blockedError, unblock } = useBlockedMembers(fetcher);
  const leaderboardVisibility = useLeaderboardVisibility(fetcher);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Kept here rather than in AuthProvider: the persisted auth user has no avatar.
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setError("");
    try {
      const data = await api<NotificationPreferences>(
        "/api/user/notification-preferences",
        { token }
      );
      cachedPrefs = { token, data };
      setPrefs(data);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : copy.stats.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!token) return;
    api<{ user: { avatarUrl?: string | null } | null }>("/api/user", { token })
      .then((data) => setAvatarUrl(data.user?.avatarUrl ?? null))
      .catch(() => {
        // Without the picture the initials still show; no error needed.
      });
  }, [token]);

  useEffect(() => {
    isPushEnabled()
      .then(setPushEnabled)
      .catch(() => setPushEnabled(false));
  }, []);

  async function choosePhoto() {
    if (!token || avatarBusy) return;
    setAvatarError("");
    // Loaded on demand: the picker is a native module, and an over-the-air
    // update can reach an older build that doesn't contain it. Importing it at
    // the top would crash this whole screen there; this way only the button
    // explains what to do.
    let ImagePicker: typeof import("expo-image-picker");
    try {
      ImagePicker = await import("expo-image-picker");
    } catch {
      setAvatarError("Update Tiki Acca from the App Store to choose a photo.");
      return;
    }
    let picked: ImagePickerResult;
    try {
      // Library-only picker: no permission prompt needed on iOS 14+ / Android 13+.
      picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
    } catch {
      setAvatarError("Couldn't open your photo library.");
      return;
    }
    if (picked.canceled) return;
    const base64 = picked.assets[0]?.base64;
    if (!base64) {
      setAvatarError("Couldn't read that photo. Try another.");
      return;
    }
    setAvatarBusy(true);
    try {
      const data = await api<AvatarResponse>("/api/user/avatar", {
        method: "PUT",
        token,
        body: JSON.stringify({ image: base64 }),
      });
      setAvatarUrl(data.avatarUrl);
    } catch (e) {
      setAvatarError(
        e instanceof ApiError ? e.message : "Couldn't upload your picture."
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  function confirmRemovePhoto() {
    Alert.alert(
      "Remove profile picture?",
      "Your initials will be shown instead.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => void removePhoto(),
        },
      ]
    );
  }

  async function removePhoto() {
    if (!token || avatarBusy) return;
    setAvatarError("");
    setAvatarBusy(true);
    try {
      const data = await api<AvatarResponse>("/api/user/avatar", {
        method: "DELETE",
        token,
      });
      setAvatarUrl(data.avatarUrl);
    } catch (e) {
      setAvatarError(
        e instanceof ApiError ? e.message : "Couldn't remove your picture."
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  function confirmDelete() {
    if (!deletePassword.trim()) {
      setDeleteError("Enter your password to confirm.");
      return;
    }
    Alert.alert(
      "Delete your account?",
      "This permanently removes your personal details and signs you out everywhere. Groups where you're the only member are deleted; others keep their history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: () => void deleteAccount(),
        },
      ]
    );
  }

  async function deleteAccount() {
    if (!token) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await api<{ ok: boolean }>("/api/user", {
        method: "DELETE",
        token,
        body: JSON.stringify({ password: deletePassword }),
      });
      await signOut();
      router.replace("/sign-in");
    } catch (e) {
      setDeleteError(
        e instanceof ApiError ? e.message : "Couldn't delete your account."
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  async function update(key: keyof NotificationPreferences, value: boolean) {
    if (!token || !prefs) return;
    const prev = prefs;
    setPrefs({ ...prefs, [key]: value });
    try {
      const data = await api<NotificationPreferences>(
        "/api/user/notification-preferences",
        {
          method: "PATCH",
          token,
          body: JSON.stringify({ [key]: value }),
        }
      );
      cachedPrefs = { token, data };
      setPrefs(data);
    } catch {
      setPrefs(prev);
      setError("Could not save preferences.");
    }
  }

  async function enablePush() {
    if (!token) return;
    setPushStatus(null);
    try {
      const result = await registerForPushNotifications(token);
      setPushEnabled(!!result);
      setPushStatus(
        result ? "Push enabled on this device." : "Permission denied or unavailable."
      );
    } catch (e) {
      setPushStatus(
        e instanceof Error ? e.message : "Could not enable push on this device."
      );
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Title>Account</Title>
      <Card>
        <Text style={styles.cardTitle}>Profile picture</Text>
        <View style={styles.avatarRow}>
          <Avatar
            name={user?.name ?? user?.firstName ?? "Member"}
            userId={user?.id ?? ""}
            size={80}
            imageUrl={avatarUrl}
          />
          <View style={styles.avatarActions}>
            <Button
              label="Choose photo"
              loading={avatarBusy}
              onPress={() => void choosePhoto()}
            />
            {avatarBusy ? <Text style={styles.hint}>Uploading…</Text> : null}
            {avatarUrl ? (
              <Button
                label="Remove photo"
                variant="secondary"
                onPress={confirmRemovePhoto}
              />
            ) : null}
          </View>
        </View>
        <Text style={styles.hint}>
          Your photo is shown to members of your groups. Without one, your
          initials are used.
        </Text>
        <ErrorText message={avatarError} />
      </Card>

      <Card>
        <Text style={styles.cardTitle}>Profile</Text>
        <Text style={styles.profileName}>
          {user?.name ?? user?.firstName ?? "Member"}
        </Text>
        {user?.email ? <Text style={styles.hint}>{user.email}</Text> : null}
      </Card>

      <Text style={styles.sectionHeading}>Notifications</Text>
      <Text style={styles.intro}>
        Get reminded to pick before kickoff, and when accas lock or settle.
      </Text>

      {loading && !prefs ? (
        <NotificationsSkeleton />
      ) : error && !prefs ? (
        <ErrorText message={error} />
      ) : prefs ? (
        <View style={styles.notificationsBlock}>
          <Card>
            <Text style={styles.cardTitle}>This device</Text>
            {pushEnabled === true ? (
              <Text style={styles.hint}>
                Push notifications are on for this device.
              </Text>
            ) : pushEnabled === false ? (
              <>
                <Text style={styles.hint}>Enable push notifications.</Text>
                <Button
                  label="Enable push on this device"
                  onPress={enablePush}
                />
              </>
            ) : null}
            {pushStatus ? <Text style={styles.hint}>{pushStatus}</Text> : null}
          </Card>

          {NOTIFICATION_PREFERENCE_SECTIONS.map((section) => (
            <View key={section.channel} style={styles.section}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              {section.items.map((item) => (
                <View key={item.key} style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.rowLabel}>{item.label}</Text>
                    <Text style={styles.hint}>{item.description}</Text>
                  </View>
                  <Switch
                    value={prefs[item.key]}
                    onValueChange={(v) => update(item.key, v)}
                    trackColor={{ true: colors.accent, false: colors.border }}
                  />
                </View>
              ))}
            </View>
          ))}
          {error ? <ErrorText message={error} /> : null}
        </View>
      ) : null}

      <Text style={styles.sectionHeading}>{copy.leaderboards.title}</Text>
      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>{copy.leaderboards.visibilityTitle}</Text>
          <Text style={styles.hint}>{copy.leaderboards.visibilityBody}</Text>
        </View>
        <Switch
          value={leaderboardVisibility.visible ?? true}
          disabled={leaderboardVisibility.visible === null || leaderboardVisibility.saving}
          onValueChange={(v) => void leaderboardVisibility.update(v)}
          trackColor={{ true: colors.accent, false: colors.border }}
        />
      </View>
      <ErrorText message={leaderboardVisibility.error} />

      {blocked.length > 0 ? (
        <Card>
          <Text style={styles.cardTitle}>{copy.blockedMembers.title}</Text>
          <Text style={styles.hint}>
            You won&apos;t see chat messages from blocked members.
          </Text>
          {blocked.map((b) => (
            <View key={b.userId} style={styles.blockedRow}>
              <Text style={styles.blockedName}>{b.name}</Text>
              <Pressable onPress={() => void unblock(b.userId)}>
                <Text style={styles.link}>{copy.blockedMembers.unblock}</Text>
              </Pressable>
            </View>
          ))}
          <ErrorText message={blockedError} />
        </Card>
      ) : null}

      <Card>
        <Text style={styles.cardTitle}>Legal &amp; support</Text>
        <Text style={styles.hint}>
          We only use essential cookies to keep you signed in, and never sell your
          data.
        </Text>
        <Pressable onPress={() => Linking.openURL(`${WEB_URL}/terms`)}>
          <Text style={styles.link}>Terms of Service</Text>
        </Pressable>
        <Pressable onPress={() => Linking.openURL(`${WEB_URL}/privacy`)}>
          <Text style={styles.link}>Privacy Notice</Text>
        </Pressable>
        <Pressable onPress={() => Linking.openURL(`${WEB_URL}/cookies`)}>
          <Text style={styles.link}>Cookie Notice</Text>
        </Pressable>
        <Pressable onPress={() => Linking.openURL("mailto:tikiacca@outlook.com")}>
          <Text style={styles.link}>Contact support</Text>
        </Pressable>
      </Card>

      <Card>
        <Text style={styles.cardTitle}>Session</Text>
        <Text style={styles.hint}>Sign out on this device.</Text>
        <Button
          label="Sign out"
          variant="secondary"
          onPress={() => signOut().then(() => router.replace("/sign-in"))}
        />
      </Card>

      <Card>
        <Text style={styles.cardTitle}>Delete account</Text>
        <Text style={styles.hint}>
          Permanently removes your personal details from Tiki Acca and signs you
          out everywhere. Group history stays for other members, shown as
          &ldquo;Former member&rdquo;. This can&apos;t be undone.
        </Text>
        {deleteOpen ? (
          <>
            <Field
              placeholder="Confirm your password"
              secureTextEntry
              autoCapitalize="none"
              value={deletePassword}
              onChangeText={(v) => {
                setDeletePassword(v);
                setDeleteError("");
              }}
            />
            <ErrorText message={deleteError} />
            <Button
              label={deleteBusy ? "Deleting…" : "Permanently delete my account"}
              loading={deleteBusy}
              onPress={confirmDelete}
            />
            <Button
              label="Cancel"
              variant="secondary"
              onPress={() => {
                setDeleteOpen(false);
                setDeletePassword("");
                setDeleteError("");
              }}
            />
          </>
        ) : (
          <Button
            label="Delete account"
            variant="secondary"
            onPress={() => setDeleteOpen(true)}
          />
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  notificationsBlock: {
    gap: 16,
  },
  skeletonCard: {
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  skeletonRow: {
    height: 72,
    borderRadius: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionHeading: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "600",
    marginTop: 8,
  },
  intro: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: -8,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 8,
  },
  avatarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  avatarActions: {
    flex: 1,
    gap: 8,
  },
  profileName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "600",
  },
  hint: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 4,
    marginBottom: 8,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    padding: 12,
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "500",
  },
  link: {
    color: colors.accent,
    fontSize: 14,
    paddingVertical: 6,
  },
  blockedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 4,
  },
  blockedName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "500",
  },
});
