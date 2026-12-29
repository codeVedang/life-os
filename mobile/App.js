import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Linking,
  Alert,
  AppState,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import * as SecureStore from "expo-secure-store";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldSetBadge: false,
  }),
});
const configured = process.env.EXPO_PUBLIC_LIFE_URL || "";
function valid(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.pathname === "/" &&
      !u.search &&
      !u.hash
      ? u.origin
      : "";
  } catch {
    return "";
  }
}
export default function App() {
  const [server, connect] = useState(""),
    [url, change] = useState(configured),
    [failed, error] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    SecureStore.getItemAsync("server").then((s) => {
      if (valid(s || configured)) connect(valid(s || configured));
    });
    const listener = AppState.addEventListener("change", (s) => {
      if (s === "active")
        ref.current?.injectJavaScript(
          'window.dispatchEvent(new Event("focus"));true;',
        );
    });
    return () => listener.remove();
  }, []);
  function inject(fn, value) {
    ref.current?.injectJavaScript(
      "if(location.origin===" +
        JSON.stringify(server) +
        "){window." +
        fn +
        "?.(" +
        JSON.stringify(value) +
        ")};true;",
    );
  }
  async function message({ nativeEvent }) {
    try {
      if (new URL(nativeEvent.url).origin !== server) return;
      const m = JSON.parse(nativeEvent.data);
      switch (m.action) {
        case "external":
          if (["http:", "https:"].includes(new URL(m.url).protocol))
            await Linking.openURL(m.url);
          break;
        case "ready": {
          const saved = JSON.parse(
            (await SecureStore.getItemAsync("access")) || "null",
          );
          if (saved?.server === server) inject("lifeLogin", saved.key);
          break;
        }
        case "save":
          await SecureStore.setItemAsync(
            "access",
            JSON.stringify({ server, key: m.key }),
          );
          break;
        case "forget":
          await SecureStore.deleteItemAsync("access");
          await Notifications.cancelAllScheduledNotificationsAsync();
          break;
        case "google":
          if (new URL(m.url).origin === "https://accounts.google.com")
            await Linking.openURL(m.url);
          break;
        case "push": {
          const permission = await Notifications.requestPermissionsAsync();
          if (!permission.granted) {
            Alert.alert("Enable notifications in iPhone Settings.");
            break;
          }
          const projectId =
            Constants.easConfig?.projectId ||
            Constants.expoConfig?.extra?.eas?.projectId;
          if (!projectId || Constants.appOwnership === "expo") {
            inject("lifeLocal", true);
            Alert.alert(
              "Local reminders enabled",
              "Open the calendar after changes on other devices to update the next 60 reminders.",
            );
            break;
          }
          const token = await Notifications.getExpoPushTokenAsync({
            projectId,
          });
          inject("lifePush", { expo: token.data });
          break;
        }
        case "schedule": {
          await Notifications.cancelAllScheduledNotificationsAsync();
          for (const r of m.items.slice(0, 60)) {
            if (r.time > Date.now())
              await Notifications.scheduleNotificationAsync({
                content: { title: "LIFE OS", body: r.title, sound: "default" },
                trigger: {
                  type: Notifications.SchedulableTriggerInputTypes.DATE,
                  date: new Date(r.time),
                },
              });
          }
          break;
        }
      }
    } catch {
      Alert.alert(
        "Unable to complete this action",
        "Check your connection and notification permissions.",
      );
    }
  }
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        {server && !failed ? (
          <WebView
            ref={ref}
            source={{ uri: server + "/" }}
            style={{ backgroundColor: "#f2d5bd" }}
            originWhitelist={["https://*"]}
            onShouldStartLoadWithRequest={({ url }) =>
              url === server || url.startsWith(server + "/")
            }
            onMessage={message}
            onError={() => error(true)}
            onHttpError={(e) => {
              if (e.nativeEvent.statusCode >= 500) error(true);
            }}
            allowsBackForwardNavigationGestures={false}
            setSupportMultipleWindows={false}
            allowFileAccess={false}
          />
        ) : (
          <View style={styles.setup}>
            <Text style={styles.title}>LIFE OS</Text>
            <Text style={styles.caption}>
              {failed
                ? "Could not reach your LIFE OS workspace."
                : "Connect to your LIFE OS workspace."}
            </Text>
            <TextInput
              accessibilityLabel="Server address"
              placeholder="https://your-server"
              placeholderTextColor="#8b6756"
              autoCorrect={false}
              autoCapitalize="none"
              keyboardType="url"
              style={styles.input}
              value={url}
              onChangeText={change}
            />
            <Pressable
              style={styles.button}
              onPress={async () => {
                const origin = valid(url.trim());
                if (!origin)
                  return Alert.alert(
                    "Enter the HTTPS address of your LIFE OS server.",
                  );
                await SecureStore.setItemAsync("server", origin);
                connect(origin);
                error(false);
              }}
            >
              <Text style={{ color: "white", fontSize: 17 }}>Connect</Text>
            </Pressable>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#402318" },
  setup: {
    flex: 1,
    backgroundColor: "#f2d5bd",
    padding: 30,
    justifyContent: "center",
    gap: 20,
  },
  title: { fontFamily: "Georgia", fontSize: 40, color: "#402318" },
  caption: { fontSize: 17, color: "#402318" },
  input: {
    backgroundColor: "#fff4e6",
    borderRadius: 18,
    padding: 16,
    fontSize: 17,
  },
  button: {
    backgroundColor: "#284d36",
    alignItems: "center",
    borderRadius: 30,
    padding: 16,
  },
});
