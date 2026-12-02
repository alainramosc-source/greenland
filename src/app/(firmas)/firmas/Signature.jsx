/* eslint-disable @next/next/no-img-element -- Outlook needs ordinary images with explicit dimensions. */
import { assetPath, divisions, socialProfiles, website, websiteLabel } from './signature-data';

const green = '#064E3B';
const linkStyle = { color: green, textDecoration: 'underline' };
const tableProps = { role: 'presentation', cellPadding: '0', cellSpacing: '0', border: '0' };
const signatureStyle = {
  borderCollapse: 'collapse',
  fontFamily: 'Arial, sans-serif',
  fontSize: '12px',
  lineHeight: '17px',
  color: '#111111',
  backgroundColor: '#FFFFFF',
};

function Asset({ image, alt, width, height }) {
  return (
    <img src={assetPath + image} alt={alt} width={width} height={height}
      style={{ display: 'block', border: 0, width: width + 'px', height: height + 'px' }} />
  );
}

function DivisionLinks() {
  return (
    <div style={{ color: green, fontSize: '10px', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
      {divisions.map(({ label, href }, index) => (
        <span key={label}>
          {index > 0 && '  |  '}
          <a href={href} style={{ color: green, textDecoration: 'none' }}>{label}</a>
        </span>
      ))}
    </div>
  );
}

function SocialLinks({ whatsapp }) {
  const profiles = whatsapp
    ? [...socialProfiles, { label: 'WhatsApp', href: whatsapp, image: 'whatsapp.png' }]
    : socialProfiles;
  return (
    <table {...tableProps} style={{ borderCollapse: 'collapse' }}>
      <tbody><tr>
        {profiles.map(({ label, href, image }, index) => (
          <td key={image} style={{ paddingRight: index === profiles.length - 1 ? 0 : '8px' }}>
            <a href={href} style={linkStyle}>
              <Asset image={image} alt={label} width={18} height={18} />
            </a>
          </td>
        ))}
      </tr></tbody>
    </table>
  );
}

function Contact({ collaborator, includeWebsite }) {
  const [emailUser, emailDomain] = collaborator.email.split('@');
  return (
    <>
      <div><a href={collaborator.phoneHref} style={linkStyle}>Tel. {collaborator.phone}</a></div>
      <div><a href={'mailto:' + collaborator.email} style={linkStyle}>{emailUser}@<wbr />{emailDomain}</a></div>
      {includeWebsite && <div><a href={website} style={linkStyle}>{websiteLabel}</a></div>}
    </>
  );
}

export default function Signature({ collaborator, variant }) {
  const compact = variant === 'reduced';
  const divider = { borderLeft: '2px solid ' + green, paddingLeft: '10px' };

  return (
    <table {...tableProps} style={signatureStyle}>
      <tbody>
        <tr>
          {!compact && (
            <td valign="top" width="110" style={{ paddingRight: '10px' }}>
              <table {...tableProps} width="110">
                <tbody>
                  <tr><td><Asset image={collaborator.portrait} alt={collaborator.name} width={110} height={110} /></td></tr>
                  <tr>
                    <td align="center" style={{ paddingTop: '8px' }}>
                      <a href={website} style={linkStyle}>
                        <Asset image="greenland-products.png" alt="Greenland Products" width={88} height={50} />
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          )}
          <td valign="top" style={divider}>
            <div style={{ fontSize: compact ? '15px' : '21px', lineHeight: compact ? '19px' : '25px', fontWeight: 'bold' }}>
              {collaborator.name}
            </div>
            {!compact && <div style={{ fontSize: '13px', lineHeight: '18px', color: '#555555', fontWeight: 'bold' }}>{collaborator.degrees}</div>}
            <div style={{ color: green, fontSize: '11px', lineHeight: '15px', fontWeight: 'bold' }}>{collaborator.position}</div>
            <div style={{ color: '#555555', paddingBottom: '4px' }}>{collaborator.company}</div>
            <Contact collaborator={collaborator} includeWebsite={!compact} />
            {!compact && (
              <div style={{ paddingTop: '8px' }}><SocialLinks whatsapp={collaborator.whatsapp} /></div>
            )}
            {!compact && (
              <div style={{ paddingTop: '8px' }}><DivisionLinks /></div>
            )}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
