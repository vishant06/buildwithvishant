import express from 'express';
import multer from 'multer';
import { tmpdir } from 'os';
import { authorize, protect } from '../middleware/authMiddleware.js';
import * as c from '../controllers/appVersionController.js';

const router = express.Router();
const admin = [protect, authorize('admin')];
const upload = multer({ dest: tmpdir(), limits: { fileSize: (Number(process.env.APK_MAX_MB) || 200) * 1024 * 1024, files: 1 } });

router.get('/', c.listPublic);
router.get('/latest', c.latestPublic);
router.get('/admin/all', admin, c.listAdmin);
router.get('/:id/download', c.download);
router.post('/', admin, upload.single('apk'), c.publish); // auth runs before the file is accepted
router.patch('/:id', admin, c.update);
router.patch('/:id/latest', admin, c.setLatest);
router.delete('/:id', admin, c.remove);

export default router;
