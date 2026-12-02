export const metadata = {
  title: 'Firmas de correo | GREENLAND',
  robots: { index: false, follow: false },
};

export default function Layout({ children }) {
  return (
    <html lang="es-MX">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
