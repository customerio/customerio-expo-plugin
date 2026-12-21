import { CustomerIO } from 'customerio-reactnative';

// Expo SDK 58 runs the app on the iOS scene lifecycle, where the generated AppDelegate no longer
// processes Live Activity URLs. Handle them here, once, before Expo Router navigates: the helper
// reports the opened event and returns the destination. Other URLs pass through unchanged.
export async function redirectSystemPath({ path }: { path: string }) {
  return CustomerIO.liveActivities.handleWidgetUrl(path);
}
