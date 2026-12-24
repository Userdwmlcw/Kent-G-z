import { Camera, Images } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { Alert, Image, Pressable, View } from "react-native";
import { authHeaders } from "@/lib/api";
import { absolute } from "@/lib/config";
import { useTheme } from "@/lib/theme";
import { Button, Muted, Row } from "./ui";

export interface Photo {
  uri: string;
  name: string;
  type: string;
}

/** Fotoğraf çek veya galeriden seç. Sunucu ayrıca EXIF/konum bilgisini silip WebP'ye çevirir. */
export async function pickPhoto(source: "camera" | "library"): Promise<Photo | null> {
  const perm = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert("İzin gerekli", source === "camera" ? "Fotoğraf çekmek için kamera izni verin." : "Galeriden seçmek için fotoğraf izni verin.");
    return null;
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, exif: false };
  const result = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  return { uri: asset.uri, name: asset.fileName ?? `foto-${Date.now()}.jpg`, type: asset.mimeType ?? "image/jpeg" };
}

/** React Native'de FormData dosya parçası {uri, name, type} biçimindedir */
export function appendPhoto(form: FormData, field: string, p: Photo): void {
  form.append(field, { uri: p.uri, name: p.name, type: p.type } as unknown as Blob);
}

export function PhotoPicker({ photos, onChange, max = 3 }: { photos: Photo[]; onChange: (p: Photo[]) => void; max?: number }) {
  const { c } = useTheme();
  const add = async (source: "camera" | "library") => {
    const p = await pickPhoto(source);
    if (p) onChange([...photos, p].slice(0, max));
  };
  return (
    <View style={{ gap: 8 }}>
      <Row>
        {photos.map((p, i) => (
          <Pressable key={p.uri} onLongPress={() => onChange(photos.filter((_, k) => k !== i))}>
            <Image source={{ uri: p.uri }} style={{ width: 84, height: 84, borderRadius: 12, backgroundColor: c.surface3 }} />
          </Pressable>
        ))}
      </Row>
      {photos.length < max ? (
        <Row>
          <Button title="Fotoğraf çek" icon={Camera} variant="secondary" onPress={() => void add("camera")} style={{ flex: 1 }} />
          <Button title="Galeri" icon={Images} variant="secondary" onPress={() => void add("library")} style={{ flex: 1 }} />
        </Row>
      ) : null}
      {photos.length > 0 ? <Muted>Kaldırmak için fotoğrafa uzun basın.</Muted> : null}
    </View>
  );
}

/** Oturum gerektiren sunucu görseli (Authorization başlığıyla) */
export function AuthImage({ url, height = 200 }: { url: string; height?: number }) {
  const { c } = useTheme();
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let alive = true;
    void authHeaders().then((h) => alive && setHeaders(h));
    return () => {
      alive = false;
    };
  }, [url]);
  if (!headers) return <View style={{ height, borderRadius: 12, backgroundColor: c.surface3 }} />;
  return <Image source={{ uri: absolute(url), headers }} style={{ width: "100%", height, borderRadius: 12, backgroundColor: c.surface3 }} resizeMode="cover" />;
}
