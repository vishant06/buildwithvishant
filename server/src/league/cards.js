// Shareable cards (SVG, 1200x630). Built only from public, server-held facts; every value is XML-escaped.
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const trim = (text, n) => (String(text).length > n ? `${String(text).slice(0, n - 1)}…` : String(text));

const frame = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1220"/><stop offset="1" stop-color="#12233f"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/><rect x="24" y="24" width="1152" height="582" rx="22" fill="none" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="2"/>
<text x="64" y="86" fill="#38bdf8" font-family="Arial,Helvetica,sans-serif" font-size="26" font-weight="700" letter-spacing="3">BUILDWITHVISHANT · CODE LEAGUE</text>${inner}
<text x="64" y="578" fill="#8da2c0" font-family="Arial,Helvetica,sans-serif" font-size="22">buildwithvishant.in/code-league</text></svg>`;

export const statsCard = ({ name, username, points, solved, streak, rank }) => frame(`
<text x="64" y="220" fill="#ffffff" font-family="Arial,Helvetica,sans-serif" font-size="64" font-weight="700">${esc(trim(name, 26))}</text>
<text x="64" y="268" fill="#8da2c0" font-family="Arial,Helvetica,sans-serif" font-size="28">@${esc(username)}</text>
${[['Points', points], ['Solved', solved], ['Streak', `${streak} d`], ['Rank', rank ? `#${rank}` : '–']].map(([label, value], i) => `<g transform="translate(${64 + i * 280},360)"><rect width="250" height="150" rx="16" fill="#ffffff" fill-opacity="0.06"/><text x="24" y="62" fill="#e5edf9" font-family="Arial,Helvetica,sans-serif" font-size="52" font-weight="700">${esc(value)}</text><text x="24" y="112" fill="#8da2c0" font-family="Arial,Helvetica,sans-serif" font-size="26">${label}</text></g>`).join('')}`);

export const certificateCard = ({ holderName, kindLabel, competition, verificationId, rank }) => frame(`
<text x="64" y="200" fill="#8da2c0" font-family="Arial,Helvetica,sans-serif" font-size="30">${esc(kindLabel)}</text>
<text x="64" y="292" fill="#ffffff" font-family="Arial,Helvetica,sans-serif" font-size="68" font-weight="700">${esc(trim(holderName, 24))}</text>
<text x="64" y="364" fill="#e5edf9" font-family="Arial,Helvetica,sans-serif" font-size="38">${esc(trim(competition, 46))}</text>
${rank ? `<text x="64" y="430" fill="#38bdf8" font-family="Arial,Helvetica,sans-serif" font-size="40" font-weight="700">Rank #${esc(rank)}</text>` : ''}
<text x="64" y="520" fill="#8da2c0" font-family="Arial,Helvetica,sans-serif" font-size="24">Verification ID ${esc(verificationId)}</text>`);

export const competitionCard = ({ title, statusLabel, participants, startAt }) => frame(`
<text x="64" y="210" fill="#38bdf8" font-family="Arial,Helvetica,sans-serif" font-size="30" font-weight="700">${esc(statusLabel)}</text>
<text x="64" y="320" fill="#ffffff" font-family="Arial,Helvetica,sans-serif" font-size="64" font-weight="700">${esc(trim(title, 30))}</text>
<text x="64" y="400" fill="#e5edf9" font-family="Arial,Helvetica,sans-serif" font-size="32">${esc(participants)} participants · starts ${esc(new Date(startAt).toDateString())}</text>`);
