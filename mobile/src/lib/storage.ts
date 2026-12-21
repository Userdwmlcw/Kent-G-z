import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Anahtar-değer saklama: telefonda iOS Keychain / Android Keystore (expo-secure-store), tarayıcıda
 * (Expo web önizlemesi ve arayüz testleri) localStorage.
 */
const web = Platform.OS === "web";

function ls(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export const SecureStorage = {
  getItem(key: string): string | null {
    return web ? (ls()?.getItem(key) ?? null) : SecureStore.getItem(key);
  },
  async setItemAsync(key: string, value: string): Promise<void> {
    if (web) ls()?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  },
  async deleteItemAsync(key: string): Promise<void> {
    if (web) ls()?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  },
};
