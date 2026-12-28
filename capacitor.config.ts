import type { CapacitorConfig } from "@capacitor/cli";

const appUrl = process.env.HISABLY_APP_URL?.replace(/\/$/, "");

const config: CapacitorConfig = {
  appId: "com.hisably.app",
  appName: "Hisably",
  webDir: "public",
  backgroundColor: "#f4f7f8",
  ...(appUrl ? { server: { url: appUrl, cleartext: false } } : {}),
};

export default config;
