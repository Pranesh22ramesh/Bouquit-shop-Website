const express = require('express');
const { asyncHandler } = require('../utils/asyncHandler');
const { ApiError } = require('../utils/apiError');
const whatsapp = require('../services/whatsappService');

const router = express.Router();
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

router.get('/webhook', (req, res, next) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  if (!whatsapp.verifyChallenge(mode, token) || typeof challenge !== 'string' || !/^\d{1,100}$/.test(challenge)) {
    return next(new ApiError(403, 'Webhook verification failed.'));
  }
  return res.type('text/plain').send(challenge);
});

router.post('/webhook', express.raw({ type: 'application/json', limit: '300kb' }), asyncHandler(async (req, res) => {
  if (!whatsapp.signed(req.body, req.get('X-Hub-Signature-256'))) throw new ApiError(403, 'Invalid webhook signature.');
  let event;
  try { event = JSON.parse(req.body.toString('utf8')); }
  catch { throw new ApiError(400, 'Invalid webhook JSON.'); }
  await whatsapp.applyWebhook(event);
  res.sendStatus(200);
}));

router.post('/jobs', asyncHandler(async (req, res) => {
  if (!whatsapp.authorizedJob(req.get('Authorization'))) throw new ApiError(403, 'Job authorization required.');
  res.json(await whatsapp.runOutbox());
}));

module.exports = router;
