import type { ConfigContext, ExpoConfig } from "expo/config";

// app.json holds the config. The web build that the Worker serves under a path
// (HFC_WEB_BASE_URL=/preview, see the export:web script) needs Expo's baseUrl
// set to that path; native builds never set it.
export default ({ config }: ConfigContext): ExpoConfig => {
  const baseUrl = process.env.HFC_WEB_BASE_URL;
  if (!baseUrl) return config as ExpoConfig;
  return { ...config, experiments: { ...config.experiments, baseUrl } } as ExpoConfig;
};
