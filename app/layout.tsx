import type { Metadata } from 'next'
import "@fontsource-variable/space-grotesk/index.css"
import { AppAnalytics } from '@/components/app-analytics'
import './globals.css'


export const metadata: Metadata = {
  title: 'LaIAMAP | Painel da LaIA',
  description: 'Painel de mapeamento de perfis da Liga Acadêmica de Inteligência Artificial',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="pt-BR" className="dark" suppressHydrationWarning>
      <head>
        <meta name="darkreader-lock" />
      </head>
      <body className={`font-sans antialiased`}>
        {children}
        <AppAnalytics />
      </body>
    </html>
  )
}
