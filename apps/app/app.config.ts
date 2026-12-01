import type { ConfigContext, ExpoConfig } from "expo/config";

// app.json holds the config. The web build is served at the site's root. If it
// ever has to live under a path again, set HFC_WEB_BASE_URL to that path when
// exporting (Expo's baseUrl); native builds never set it.
export default ({ config }: ConfigContext): ExpoConfig => {
  const baseUrl = process.env.HFC_WEB_BASE_URL;
  if (!baseUrl) return config as ExpoConfig;
  return { ...config, experiments: { ...config.experiments, baseUrl } } as ExpoConfig;
};
