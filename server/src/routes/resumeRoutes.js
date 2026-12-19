import express from 'express';
import { getLatestResume, uploadLatestResume } from '../controllers/resumeController.js';
import { authorize, protect } from '../middleware/authMiddleware.js';
import { uploadResume } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.get('/latest', getLatestResume);
// Replaces the resume everyone sees on the website: administrators only. Auth runs BEFORE multer so that
// anonymous or non-admin requests never get a file parsed or uploaded to Cloudinary.
router.post('/upload', protect, authorize('admin'), uploadResume.single('resume'), uploadLatestResume);

export default router;
