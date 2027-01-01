export const metadata={title:'GreenLand · Facturapi TEST',robots:{index:false,follow:false}};
export default function Layout({children}){return <html lang="es"><body style={{margin:0}}><style>{`
*{box-sizing:border-box}body{background:#f3f6f1;color:#182634;font:16px/1.55 system-ui}header{padding:20px 6%;background:#152334;color:white;font-weight:650}
section{background:white;border:1px solid #d6e0d5;border-radius:22px;max-width:700px;margin:6vh auto;padding:clamp(18px,5vw,46px);box-shadow:0 16px 50px #16231008}
b{color:#496c09;font-size:12px;letter-spacing:1px}h1{margin:8px 0}p{color:#425569;overflow-wrap:anywhere}input:not([type=checkbox]){display:block;padding:14px;width:100%;border:1px solid #bdcaba;border-radius:10px;margin-bottom:14px}
table{width:100%;text-align:left;border-collapse:collapse}th,td{padding:12px 4px;border-bottom:1px solid #e2e8eb}code{white-space:pre}button{cursor:pointer;font:bold 15px system-ui;background:#476d06;color:white;border:none;border-radius:24px;padding:12px 18px;margin:5px 8px 5px 0}button:disabled{opacity:.45;cursor:default}.alt{background:#edf1f6;color:#243649}hr{border:0;border-bottom:1px solid #e1e4e7;margin:25px 0}
`}</style>{children}</body></html>}
