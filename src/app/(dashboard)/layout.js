import '@/app/globals.css';
import DashboardShell from './DashboardShell';

export const metadata={title:'GreenLand · Contabilidad TEST',robots:{index:false,follow:false}};

export default function Layout({ children }) {
  return (
    <html lang="es"><body>
      <DashboardShell>{children}</DashboardShell>
    </body></html>
  );
}
