import express from 'express'; import { authorize, protect } from '../middleware/authMiddleware.js'; import { deleteUser, stats, updateUser, updateUserRole, users } from '../controllers/adminController.js';
import { createProject, deleteProject, getProjects, updateProject } from '../controllers/projectController.js';
import { uploadProjectImage } from '../middleware/uploadMiddleware.js';
const router = express.Router(); router.use(protect, authorize('admin')); router.get('/portfolio', getProjects);
router.post('/portfolio', uploadProjectImage.single('image'), createProject);
router.put('/portfolio/:id', uploadProjectImage.single('image'), updateProject);
router.delete('/portfolio/:id', deleteProject);
router.get('/stats', stats); router.get('/users', users); router.patch('/users/:id/role', updateUserRole); router.patch('/users/:id', updateUser); router.delete('/users/:id', deleteUser); export default router;
