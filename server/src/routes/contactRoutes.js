import express from 'express';
import { createMessage, getMessages } from '../controllers/contactController.js';
import { authorize, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/', createMessage);
// Contact-form messages contain other people's names, emails and text: administrators only.
router.get('/messages', protect, authorize('admin'), getMessages);

export default router;
