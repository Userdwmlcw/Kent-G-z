import { lazy, Suspense, useEffect, type ComponentType } from "react";
import { createBrowserRouter, Outlet, RouterProvider, useRouteError } from "react-router";
import { Providers } from "@/components/providers";
import { ErrorState } from "@/components/ui/states";
import { Home } from "@/pages/home";

/** Sayfa başlığı: "Komuta ve Kontrol · KentGöz" */
function Titled({ title, page: Page }: { title: string; page: ComponentType }) {
  useEffect(() => {
    document.title = `${title} · KentGöz`;
  }, [title]);
  return <Page />;
}

function page(title: string, load: () => Promise<{ default: ComponentType }>) {
  const Page = lazy(load);
  return <Titled title={title} page={Page} />;
}

function Spinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Yükleniyor">
      <span className="size-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
    </div>
  );
}

function RouteError() {
  const error = useRouteError() as { status?: number; message?: string } | undefined;
  const notFound = error?.status === 404;
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <ErrorState
        className="max-w-md"
        title={notFound ? "Sayfa bulunamadı" : "Beklenmeyen bir hata oluştu"}
        message={notFound ? "Adresi kontrol edin veya ana sayfaya dönün." : (error?.message ?? "Sayfayı yenileyin.")}
        onRetry={() => window.location.assign("/")}
      />
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: (
      <Suspense fallback={<Spinner />}>
        <Outlet />
      </Suspense>
    ),
    errorElement: <RouteError />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/giris", element: page("Giriş", () => import("@/pages/login")) },
      { path: "/vatandas", element: page("Sorun Bildir", () => import("@/pages/citizen")) },
      { path: "/komuta", element: page("Komuta ve Kontrol", () => import("@/pages/command")) },
      { path: "/saha", element: page("Saha Görevleri", () => import("@/pages/field")) },
      { path: "/kameralar", element: page("Kamera İzleme Merkezi", () => import("@/pages/cameras")) },
      { path: "/rapor", element: page("Kent Sağlığı Raporu", () => import("@/pages/report")) },
      { path: "/atik", element: page("Akıllı Atık Yönetimi", () => import("@/pages/waste")) },
      { path: "/drone", element: page("Drone Gözetim Merkezi", () => import("@/pages/drones")) },
    ],
  },
]);

export function App() {
  return (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  );
}
