// Lets Node resolve the Expo / React Native packages the services import, using tiny stand-ins (see tests/stubs).
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
