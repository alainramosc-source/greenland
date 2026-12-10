/* eslint-disable @next/next/no-img-element -- The logo uses the same static asset as the signatures. */
import Signature from './Signature';
import CopySignature from './CopySignature';
import { assetPath, collaborators } from './signature-data';
import './signatures.css';

const variants = [
  { id: 'full', title: 'Mensajes nuevos', description: 'Firma completa con fotografía, datos de contacto y redes.' },
  { id: 'reduced', title: 'Respuestas y reenvíos', description: 'Firma reducida para conversaciones de correo.' },
];

export default function SignaturesPage() {
  return (
    <main className="signatures-page">
      <header className="signatures-heading">
        <img src={assetPath + 'greenland-products.png'} width="104" height="59" alt="Greenland Products" />
        <h1>Firmas para Outlook</h1>
        <p>Copia una firma y pégala en el editor de firmas de Outlook.</p>
        {process.env.NODE_ENV === 'development' && (
          <p className="local-note">Vista previa local. El HTML copiado usa las URLs corporativas, disponibles cuando se publiquen las imágenes.</p>
        )}
      </header>
      {collaborators.map((collaborator) => (
        <section key={collaborator.id} aria-labelledby={collaborator.id}>
          <h2 id={collaborator.id}>{collaborator.name}</h2>
          <div className="signature-options">
            {variants.map(({ id, title, description }) => {
              const previewId = collaborator.id + '-' + id;
              return (
                <article className={'signature-option option-' + id} key={id}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <div className="signature-preview" id={previewId}>
                    <Signature collaborator={collaborator} variant={id} />
                  </div>
                  <CopySignature previewId={previewId} />
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </main>
  );
}
