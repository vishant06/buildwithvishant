export default {};
export const Paths = { cache: 'file:///cache/' };
export class File { constructor(...parts) { this.uri = parts.join(''); } create() {} write() {} }
