import type { Metadata, Viewport } from 'next';
import './globals.css';
import '@/fonts/fonts.css';
import '@/fonts/vazirmatn.css';
import { FontPreloads } from '@/components/fonts/FontPreloads';
import { PwaBootstrap } from '@/components/pwa/PwaBootstrap';
import { LocaleProvider } from '@/components/i18n/LocaleProvider';
import { LocaleToaster } from '@/components/i18n/LocaleToaster';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { themeBootstrapScript } from '@/components/theme/themeScript';
import { localeBootstrapScript } from '@/lib/i18n';
import { CONSOLE_FONT_PRELOADS } from '@/fonts/preloads';
import { docs } from '@/lib/docs';
import { DISCOVERY_KEYWORDS, getPublicSiteUrl } from '@/lib/site';
import { CONNECTOR_COUNT } from '@/data/connectorCount';

const siteUrl = getPublicSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: 'FCA AiSOC',
  title: {
    default: 'FCA AiSOC — AI Security Operations Center',
    template: '%s | FCA AiSOC',
  },
  description:
    'FCA AiSOC is a self-hostable AI-powered Security Operations Center (SOC). Real-time threat detection, alert fusion, purple-team exercises, MITRE ATT&CK-aware autonomous investigation, and detection-as-code.',
  keywords: [...DISCOVERY_KEYWORDS],
  authors: [{ name: 'FCA AiSOC', url: 'https://github.com/beenuar/AiSOC' }],
  creator: 'FCA AiSOC',
  publisher: 'FCA AiSOC',
  category: 'cybersecurity',
  classification: 'Security Software',
  openGraph: {
    title: 'FCA AiSOC — AI Security Operations Center',
    description:
      'Self-hostable AI SOC with real-time threat detection, alert fusion, purple-team drills, MITRE ATT&CK investigation, and detection-as-code.',
    type: 'website',
    siteName: 'FCA AiSOC',
    url: siteUrl,
    locale: 'fa_IR',
    alternateLocale: ['en_US'],
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'FCA AiSOC — AI SOC platform for security operations teams',
        type: 'image/png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FCA AiSOC — AI SOC Platform',
    description:
      'AI-powered SOC: threat detection, alert fusion, purple team, MITRE ATT&CK mapping, detection-as-code, and eval harness in CI.',
    site: '@aisoc_dev',
    creator: '@aisoc_dev',
  },
  icons: {
    // Single SVG favicon — modern browsers (Chrome 80+, Safari 16+, Firefox 41+,
    // Edge) all support this. We intentionally do not advertise /favicon.ico
    // because we don't ship a binary .ico file; declaring one only produces
    // 404s in the browser network tab.
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icons/icon-192.svg', type: 'image/svg+xml' }],
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    title: 'FCA AiSOC',
    statusBarStyle: 'black-translucent',
  },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true } },
  alternates: { canonical: siteUrl },
};

export const viewport: Viewport = {
  themeColor: '#0a0d14',
  width: 'device-width',
  initialScale: 1,
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      name: 'AiSOC',
      url: siteUrl,
      logo: `${siteUrl}/favicon.svg`,
      description:
        'Community-driven, AGPL-3.0-licensed AI security operations platform with a public demo and self-host path.',
      sameAs: ['https://github.com/beenuar/AiSOC'],
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'technical support',
        url: 'https://github.com/beenuar/AiSOC/issues',
      },
    },
    {
      '@type': 'SoftwareApplication',
      name: 'AiSOC',
      alternateName: ['AI SOC', 'AiSOC Platform', 'Open Source SOC'],
      applicationCategory: 'SecurityApplication',
      applicationSubCategory: 'Security Operations Center',
      operatingSystem: 'Linux, macOS, Docker',
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
        description: 'Free, open-source, self-hostable',
      },
      url: siteUrl,
      downloadUrl: 'https://github.com/beenuar/AiSOC',
      installUrl: docs('quickstart'),
      releaseNotes: 'https://github.com/beenuar/AiSOC/releases',
      featureList: [
        `Click-and-connect ${CONNECTOR_COUNT} security sources (EDR, SIEM, cloud, IAM, SaaS) with encrypted credential vault`,
        'Real-time threat detection and alert fusion',
        'Entity risk-based alerting (RBA) queue',
        'Autonomous alert triage agent with confidence-scored verdicts',
        'Conversational, multi-turn investigation copilot',
        'MITRE ATT&CK mapping, coverage heatmap, and gap advisor',
        'Purple team simulation with detection drift tracking',
        'Detection-as-code with Sigma rule support and NL authoring',
        'Federated search across Splunk, Sentinel, and Elastic',
        'Hunt-as-code threat hunting engine',
        'Detection proposals and community-driven rule lifecycle',
        'Adversary simulation eval harness (200 incidents)',
        'SLA tracking, automated compliance evidence, and AI-generated incident reports',
        'MSSP multi-tenant support, shift-handoff dashboard, and team analytics',
        'External Attack Surface Management (EASM) and detection tuning workbench',
        'STIX 2.1 / TAXII 2.1 publishing and air-gap deployment configuration',
        'Self-hosted deployment with Docker Compose',
      ],
      screenshot: `${siteUrl}/og-image.png`,
    },
    {
      '@type': 'WebSite',
      name: 'AiSOC',
      url: siteUrl,
      description: 'Open-source AI-powered Security Operations Center',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${siteUrl}/search?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // Default to `data-theme="dark"` for SSR so that the markup React sends
    // matches what the bootstrap script will write before hydration. The
    // bootstrap script (rendered first thing inside <body>) flips this to
    // light/system if the user previously chose so, before any pixels are
    // painted — that's why we don't see a flash.
    // `font-console-vars` declares --font-inter and --font-mono, which the
    // Tailwind `sans` and `mono` stacks read. It replaces the two class names
    // `next/font/google` used to generate for the same two variables.
    // Product default is Persian RTL. The locale bootstrap script below
    // rewrites lang/dir from storage before paint; suppressHydrationWarning
    // covers the gap when a returning operator chose English.
    <html lang="fa-IR" dir="rtl" data-theme="dark" className="font-console-vars" suppressHydrationWarning>
      <body className="bg-surface-base text-fg-primary antialiased">
        <FontPreloads hrefs={CONSOLE_FONT_PRELOADS} />
        <script
          // eslint-disable-next-line react/no-danger -- pre-hydration theme bootstrap
          dangerouslySetInnerHTML={{ __html: themeBootstrapScript }}
        />
        <script
          // eslint-disable-next-line react/no-danger -- pre-hydration locale bootstrap
          dangerouslySetInnerHTML={{ __html: localeBootstrapScript }}
        />
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger -- JSON-LD for SEO crawlers
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <PwaBootstrap />
        <LocaleProvider>
          <ThemeProvider>
            {children}
            <LocaleToaster />
          </ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
