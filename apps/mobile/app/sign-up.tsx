import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { LogoMark } from "@/components/logo";
import { Button, ErrorText, Field, LinkText, Screen, Subtitle, Title } from "@/components/ui";
import { colors } from "@/config";
import { redirectAfterAuth } from "@/lib/auth-redirect";
import { checkEmailFormat, copy } from "@tiki-acca/shared";
import { router } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

export default function SignUpScreen() {
  const { signUp } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmedAdult, setConfirmedAdult] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    // Same rules the server applies — catches typos without a round trip.
    const emailCheck = checkEmailFormat(email);
    if (!emailCheck.ok) {
      setError(emailCheck.message);
      return;
    }
    if (!confirmedAdult) {
      setError(copy.signUp.adultConfirmationRequired);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const user = await signUp(
        firstName.trim(),
        lastName.trim(),
        email.trim(),
        password,
        confirmedAdult
      );
      redirectAfterAuth(user);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Sign up failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Screen>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <LogoMark size={34} />
          <Title>Join Tiki Acca</Title>
        </View>
        <Subtitle>Create your account</Subtitle>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field placeholder="First name" value={firstName} onChangeText={setFirstName} />
          </View>
          <View style={{ flex: 1 }}>
            <Field placeholder="Last name" value={lastName} onChangeText={setLastName} />
          </View>
        </View>
        <Field
          placeholder="Email"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />

        <Field
          placeholder="Password (min 8 chars)"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        <Pressable
          style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}
          onPress={() => setConfirmedAdult((c) => !c)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: confirmedAdult }}
          accessibilityLabel={copy.signUp.adultConfirmationLabel}
          hitSlop={8}
        >
          <View style={[styles.checkBox, confirmedAdult && styles.checkBoxOn]}>
            {confirmedAdult ? <Text style={styles.checkMark}>✓</Text> : null}
          </View>
          <Text style={styles.checkLabel}>{copy.signUp.adultConfirmationLabel}</Text>
        </Pressable>
        <ErrorText message={error} />
        <Button label="Sign up" onPress={handleSubmit} loading={loading} />
        <LinkText label="Already have an account?" onPress={() => router.back()} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 6,
    marginBottom: 12,
  },
  checkBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBoxOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  checkMark: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: "700",
  },
  checkLabel: {
    color: colors.text,
    fontSize: 15,
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
