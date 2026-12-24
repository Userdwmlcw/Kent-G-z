import { Map as MapIcon, Navigation } from "lucide-react-native";
import { Linking, Platform } from "react-native";
import type { GeoReference } from "@/lib/types";
import { Button, Card, Muted, Row, T } from "./ui";

/** Koordinat aktarımı ve telefonun navigasyon uygulamasıyla yol tarifi */
export function Coordinates({ geo }: { geo: GeoReference }) {
  const navigate = () => {
    const url = Platform.OS === "ios" ? `maps://?daddr=${geo.latitude},${geo.longitude}&dirflg=d` : `google.navigation:q=${geo.latitude},${geo.longitude}`;
    void Linking.openURL(url).catch(() => Linking.openURL(geo.directionsUrl));
  };
  return (
    <Card>
      <Muted>KOORDİNAT (WGS84)</Muted>
      <T weight="700" style={{ fontVariant: ["tabular-nums"] }}>{geo.decimal}</T>
      <Muted>{geo.dms}</Muted>
      <Row>
        <Button title="Yol tarifi" icon={Navigation} onPress={navigate} style={{ flex: 1 }} />
        <Button title="Haritada aç" icon={MapIcon} variant="secondary" onPress={() => void Linking.openURL(geo.googleMapsUrl)} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}
