// app/layout.tsx
import "./globals.css";
import {
  ThemeProvider,
  HeaderWrapper,
  Footer,
  PermissionsManager,
} from "../components/layout";
import { Toaster } from "sonner"
import { AuthWrapper } from "../components/auth";
import VersionCheckInitializer from "../components/VersionCheckInitializer";
import ReminderNotificationsInitializer from "../components/funciones/ReminderNotificationsInitializer";
import SystemNotesInitializer from "../components/funciones/SystemNotesInitializer";
import { XmlEgresosProvider } from "../components/xml/XmlEgresosProvider";
import BackToTop from "../components/ui/BackToTop";
import SubscriptionNotice from "../components/subscription/SubscriptionNotice";
import OwnerChatWidget from "../components/chat/OwnerChatWidget";
import SinpeNotificationsInitializer from "../components/sinpe/SinpeNotificationsInitializer";
import {
  FloatingActionsDock,
  FloatingActionsProvider,
} from "../components/ui/FloatingActionsDock";
import { MaintenanceProvider } from "../contexts/MaintenanceContext";
import { MaintenanceGate } from "../components/maintenance";
import { SessionListenerPreferencesProvider } from "../contexts/SessionListenerPreferencesContext";
import { SeasonalEffectsProvider } from "../components/celebraciones";
import SeasonalEffectsHostLazy from "../components/celebraciones/SeasonalEffectsHostLazy";
import ServiceWorkerRegistrar from "../components/pwa/ServiceWorkerRegistrar";
import NativeNotificationsInitializer from "../components/notifications/NativeNotificationsInitializer";
import OfflineStatusOverlay from "../components/OfflineStatusOverlay";
import RegistroTucanSyncInitializer from "../components/RegistroTucanSyncInitializer";

export const metadata = {
  title: "Inicio | Time Master",
  description:
    "Plataforma para gestión de precios, escaneo de códigos de barras, control de inventario y horarios laborales",
  icons: {
    icon: [
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: "/apple-touch-icon.png",
    other: [
      {
        rel: "android-chrome-192x192",
        url: "/android-chrome-192x192.png",
      },
      {
        rel: "android-chrome-512x512",
        url: "/android-chrome-512x512.png",
      },
    ],
  },
  manifest: "/site.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Time Master",
  },
  verification: {
    google: "9TNvqvQrFhVHvPtQR01Du1GhCiG1yjPPvCgJTGf09w0",
  },
  authors: [{ name: "AndersFloresM" }, { name: "AlvaroChavesC" }],
  creator: "AndersFloresM",
  robots: "index, follow",
  generator: "Next.js",
  applicationName: "Time Master",
  keywords: [
    "Time Master",
    "calculadora",
    "contador",
    "escaner",
    "precio",
    "codigo barras",
    "horarios laborales",
    "inventario",
  ],
  category: "business",
  other: {
    copyright: "2025 Time Master - AndersFloresM & AlvaroChavesC",
    "mobile-web-app-capable": "yes",
    "msapplication-TileColor": "#2563eb",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2563eb",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className="min-h-full bg-white dark:bg-[#0d1117]"
    >
      <head suppressHydrationWarning>
        <link rel="preconnect" href="https://firebasestorage.googleapis.com" />
        <link rel="preconnect" href="https://www.googleapis.com" />
        <link
          rel="dns-prefetch"
          href="https://firebasestorage.googleapis.com"
        />
        <link rel="dns-prefetch" href="https://www.googleapis.com" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebApplication",
              name: "Time Master",
              description:
                "Plataforma integral para gestión de precios, escaneo de códigos de barras, control de inventario y horarios laborales",
              url: "https://www.timemaster.es/",
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              offers: {
                "@type": "Offer",
                price: "0",
                priceCurrency: "USD",
              },
              author: {
                "@type": "Organization",
                name: "Time Master",
                url: "https://github.com/FloresAnders/Time-Master",
              },
            }),
          }}
        />
      </head>
      <body
        className="bg-background text-foreground transition-colors duration-500 min-h-screen flex flex-col"
        suppressHydrationWarning
      >
        <ServiceWorkerRegistrar />
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          <AuthWrapper>
            <SessionListenerPreferencesProvider>
              <MaintenanceProvider>
                <SeasonalEffectsProvider>
                  <MaintenanceGate>
                    <PermissionsManager>
                  <XmlEgresosProvider>
                    <FloatingActionsProvider>
                      <VersionCheckInitializer />
                      <ReminderNotificationsInitializer />
                      <SinpeNotificationsInitializer />
                      <NativeNotificationsInitializer />
                      <SystemNotesInitializer />
                      <RegistroTucanSyncInitializer />
                      <SubscriptionNotice />
                      <SeasonalEffectsHostLazy />
                      <HeaderWrapper />
                      <main role="main" className="flex-1 flex flex-col w-full lg:pl-[var(--admin-sidebar-width)] transition-[padding] duration-300">
                        <div className="w-full" suppressHydrationWarning>
                          {children}
                        </div>
                      </main>
                      <OwnerChatWidget />
                      <FloatingActionsDock />
                      <BackToTop />
                      <Footer />
                      <OfflineStatusOverlay />
                    </FloatingActionsProvider>
                  </XmlEgresosProvider>
                  <Toaster
                    position="top-right"
                    richColors
                    closeButton
                    duration={3000}
                  />
                    </PermissionsManager>
                  </MaintenanceGate>
                </SeasonalEffectsProvider>
              </MaintenanceProvider>
            </SessionListenerPreferencesProvider>
          </AuthWrapper>
        </ThemeProvider>
      </body>
    </html>
  );
}
