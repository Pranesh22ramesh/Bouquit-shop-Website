const express = require('express');
const { protect, verifiedCustomer } = require('../middleware/authMiddleware');
const { validateRequest } = require('../middleware/validateRequest');
const { strictRequest } = require('../middleware/strictRequest');
const { authenticatedLimiter, uploadLimiter } = require('../middleware/rateLimiter');
const { upload } = require('../middleware/uploadMiddleware');
const { asyncHandler } = require('../utils/asyncHandler');
const references = require('../services/orderReferenceService');
const orderController = require('../controllers/orderController');

const router = express.Router();

router.use(protect, authenticatedLimiter);

router.post('/reference', verifiedCustomer, uploadLimiter, upload.single('image'), strictRequest(),
  asyncHandler(async (req, res) => res.status(201).json(await references.storeReference(req.user.id, req.file))));
router.get('/:id/reference/:referenceId', strictRequest({ params: ['id', 'referenceId'] }), asyncHandler(async (req, res) => {
  const bytes = await references.readReference(req.user, req.params.id, req.params.referenceId);
  res.set('Cache-Control', 'private, no-store').attachment('order-reference.webp').type('image/webp').send(bytes);
}));
router.post('/', verifiedCustomer, strictRequest({ body: ['shippingAddress', 'paymentMethod', 'deliveryDate'], nestedBody: { shippingAddress: ['address', 'city', 'postalCode', 'country'] } }), orderController.orderValidators, validateRequest, orderController.createOrder);
router.get('/myorders', strictRequest(), orderController.getMyOrders);
router.get('/:id', strictRequest({ params: ['id'] }), orderController.orderIdValidator, validateRequest, orderController.getOrderById);

module.exports = router;
