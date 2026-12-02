import { ArrowRight, HardHat, HeartPulse, Map, Megaphone, Plane, Trash2, Video } from "lucide-react";
import { Link } from "react-router";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

const SCREENS = [
  {
    href: "/vatandas",
    icon: Megaphone,
    title: "Vatandaş Bildirim Portalı",
    text: "Haritadan veya GPS ile konum seçin, fotoğraf ekleyin, takip koduyla bildiriminizi izleyin.",
    tag: "Mobil uyumlu",
  },
  {
    href: "/komuta",
    icon: Map,
    title: "Komuta ve Kontrol Haritası",
    text: "Canlı bildirim akışı, kör nokta ısı haritası ve sahadaki en yakın ekibe öncelikli atama.",
    tag: "Operatör · Yönetici",
  },
  {
    href: "/saha",
    icon: HardHat,
    title: "Saha Ekibi Görev Ekranı",
    text: "Atanan işler, yol tarifi ve fotoğraflı onarım kapanışı; konum paylaşımıyla en yakın işe yönlendirme.",
    tag: "Saha personeli",
  },
  {
    href: "/atik",
    icon: Trash2,
    title: "Akıllı Atık Yönetimi",
    text: "Konteyner doluluk sensörleri, taşmadan önce otomatik toplama görevi ve yol kenarı kirlilik noktaları.",
    tag: "Sensör · MQTT",
  },
  {
    href: "/drone",
    icon: Plane,
    title: "Drone Gözetim Merkezi",
    text: "Kuşbakışı tespitler (kar, buz, çöp, trafik) onay kuyruğuna düşer; tek tıkla önerilen ekibe gider.",
    tag: "Yer istasyonu · MQTT",
  },
  {
    href: "/kameralar",
    icon: Video,
    title: "Kamera İzleme Merkezi",
    text: "Kent kameralarından durum gözlemi ve doğrudan saha ekibine iş emri.",
    tag: "Operatör",
  },
  {
    href: "/rapor",
    icon: HeartPulse,
    title: "Kent Sağlığı Raporu",
    text: "Mahalle yoğunluğu, ekip SLA'ları, yağış–arıza ilişkisi ve kestirimci bakım listesi.",
    tag: "Analist · Yönetici",
  },
];

export function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 py-6 sm:px-6">
      <header className="flex items-center justify-between">
        <Brand subtitle="Erzurum Büyükşehir · Pilot" />
        <ThemeToggle />
      </header>

      <section className="py-12 sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-wider text-accent">Akıllı kent sorun yönetimi</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-fg sm:text-4xl">
          Kentin kör noktalarını görün, sahadaki ekibi doğru yere yönlendirin.
        </h1>
        <p className="mt-4 max-w-2xl text-muted">
          Altyapı, atık, karayolu, aydınlatma ve meteorolojik olaylara bağlı sorunlar tek platformda toplanır; tekrarlayan
          bildirimler birleştirilir, sahadaki en yakın ekip öne çıkarılır.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SCREENS.map(({ href, icon: Icon, title, text, tag }) => (
          <Link
            key={href}
            to={href}
            className="group flex flex-col rounded-2xl border border-border bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-accent hover:shadow-md"
          >
            <span className="flex size-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Icon className="size-5" />
            </span>
            <span className="mt-4 text-xs font-medium text-muted">{tag}</span>
            <span className="mt-1 text-lg font-semibold text-fg">{title}</span>
            <span className="mt-2 flex-1 text-sm text-muted">{text}</span>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-accent">
              Aç <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </section>

      <footer className="mt-auto pt-12 text-xs text-muted">
        KentGöz · Bitirme projesi · Harita verileri © OpenStreetMap katkıcıları, © CARTO
      </footer>
    </main>
  );
}
