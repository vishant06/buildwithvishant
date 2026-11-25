// Certificate of achievement as a PDF (pdfkit is already a dependency: it renders the Notes PDF export too).
// The certificate only states facts that came from the finalised results; the PDF is generated on request,
// nothing about it is stored or editable by the user.
const KIND = {
  winner: { title: 'CERTIFICATE OF EXCELLENCE', line: (r) => `secured 1st place (Winner) in` },
  runner_up: { title: 'CERTIFICATE OF ACHIEVEMENT', line: (r) => `secured ${ordinal(r)} place in` },
  top: { title: 'CERTIFICATE OF ACHIEVEMENT', line: (r) => `finished in the top ${r <= 10 ? 10 : r} (rank ${r}) of` },
  participation: { title: 'CERTIFICATE OF PARTICIPATION', line: () => 'successfully participated in' }
};
export const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
export const certificateText = (cert, competition) => ({ title: KIND[cert.kind].title, line: KIND[cert.kind].line(cert.rank), competition: competition.title, holder: cert.holderName });

export const renderCertificate = async (cert, competition, { siteUrl = 'https://buildwithvishant.in', PDFDocument } = {}) => {
  const Doc = PDFDocument || (await import('pdfkit')).default;
  const text = certificateText(cert, competition);
  const doc = new Doc({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `${text.title} - ${cert.holderName}`, Author: 'BuildWithVishant', Subject: competition.title } });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width;
  const H = doc.page.height;

  doc.rect(0, 0, W, H).fill('#0b1220');
  doc.rect(24, 24, W - 48, H - 48).lineWidth(2).stroke('#38bdf8');
  doc.rect(34, 34, W - 68, H - 68).lineWidth(0.6).stroke('#1e3a5f');
  doc.fillColor('#38bdf8').font('Helvetica-Bold').fontSize(13).text('BUILDWITHVISHANT  ·  CODE LEAGUE', 0, 70, { width: W, align: 'center', characterSpacing: 3 });
  doc.fillColor('#e5edf9').font('Helvetica-Bold').fontSize(34).text(text.title, 0, 112, { width: W, align: 'center' });
  doc.fillColor('#8da2c0').font('Helvetica').fontSize(14).text('This certificate is proudly presented to', 0, 178, { width: W, align: 'center' });
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(40).text(text.holder, 60, 210, { width: W - 120, align: 'center', lineBreak: false, ellipsis: true });
  doc.moveTo(W / 2 - 170, 266).lineTo(W / 2 + 170, 266).lineWidth(1).stroke('#38bdf8');
  doc.fillColor('#8da2c0').font('Helvetica').fontSize(15).text(text.line, 0, 288, { width: W, align: 'center' });
  doc.fillColor('#e5edf9').font('Helvetica-Bold').fontSize(24).text(text.competition, 60, 316, { width: W - 120, align: 'center' });
  if (cert.kind !== 'participation' || cert.solved) {
    doc.fillColor('#8da2c0').font('Helvetica').fontSize(13).text(`Score ${cert.score ?? 0}   ·   Problems solved ${cert.solved ?? 0}${cert.rank ? `   ·   Rank ${cert.rank}` : ''}`, 0, 372, { width: W, align: 'center' });
  }
  const issued = new Date(cert.issuedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  doc.fillColor('#8da2c0').font('Helvetica').fontSize(11).text(`Issued ${issued}`, 70, H - 120, { width: 240, align: 'left' });
  doc.fillColor('#e5edf9').font('Helvetica-Bold').fontSize(14).text('Vishant Kohli', W - 310, H - 128, { width: 240, align: 'right' });
  doc.fillColor('#8da2c0').font('Helvetica').fontSize(10).text('Founder, BuildWithVishant', W - 310, H - 108, { width: 240, align: 'right' });
  doc.fillColor('#8da2c0').font('Helvetica').fontSize(10).text(`Certificate ID ${cert.verificationId}`, 0, H - 78, { width: W, align: 'center' });
  doc.fillColor('#38bdf8').fontSize(10).text(`Verify at ${siteUrl}/code-league/verify/${cert.verificationId}`, 0, H - 62, { width: W, align: 'center' });
  doc.end();
  return done;
};
