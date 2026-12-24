import { useState } from "react";
import { View } from "react-native";
import { Button, Card, ErrorBox, Field, Muted, Pill, Row, Screen, T, Title } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useTrack } from "@/lib/queries";
import { formatDate, LIFECYCLE } from "@/lib/style";
import { useTheme } from "@/lib/theme";

export default function TrackScreen() {
  const { c } = useTheme();
  const [input, setInput] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const q = useTrack(code);
  return (
    <Screen>
      <Title eyebrow="Vatandaş" sub="Takip koduyla bildirimin durumunu görün (giriş gerekmez)">Takip et</Title>
      <Card>
        <Field label="Takip kodu" value={input} onChangeText={(v) => setInput(v.toUpperCase())} autoCapitalize="characters" placeholder="KG-26-7QF3KM2A" />
        <Button title="Sorgula" onPress={() => setCode(input.trim())} loading={q.isFetching} disabled={input.trim().length < 13} />
      </Card>
      {q.error ? <ErrorBox message={errorMessage(q.error)} /> : null}
      {q.data ? (
        <Card>
          <Row>
            <T weight="800" size={18}>{q.data.trackingCode}</T>
            <Pill label={q.data.statusLabel} color={LIFECYCLE[q.data.lifecycle].color} solid />
          </Row>
          <T>{q.data.category.name}{q.data.neighbourhood ? ` · ${q.data.neighbourhood}` : ""}</T>
          {q.data.responsibleUnit ? <Muted>Sorumlu birim: {q.data.responsibleUnit}</Muted> : null}
          <Muted>{q.data.reportCount} bildirim · ilk bildirim {formatDate(q.data.firstReportedAt)}</Muted>
          <View style={{ marginTop: 8, gap: 10 }}>
            {q.data.timeline.map((t, i) => (
              <Row key={`${t.status}-${t.at}`} gap={10}>
                <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: i === q.data.timeline.length - 1 ? c.accent : c.surface3 }} />
                <View style={{ flex: 1 }}>
                  <T weight={i === q.data.timeline.length - 1 ? "700" : "500"}>{t.label}</T>
                  <Muted>{formatDate(t.at)}</Muted>
                </View>
              </Row>
            ))}
          </View>
          {q.data.hasResolutionPhoto ? <Pill label="Onarım fotoğrafı eklendi" color={c.resolved} /> : null}
        </Card>
      ) : null}
    </Screen>
  );
}
