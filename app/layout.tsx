import type { Metadata } from 'next'
import "@fontsource-variable/space-grotesk/index.css"
import './globals.css'


export const metadata: Metadata = {
  title:"LaIAMAP",
  robots:{index:false,follow:false,nocache:true},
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
      </body>
    </html>
  )
}
