const { prisma } = require('../config/prisma');
const { verifyAccessToken } = require('../utils/token');
const { ApiError } = require('../utils/apiError');
const { hasOwnerFactor, ownerOnly } = require('../services/ownerAuthService');

const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) return next(new ApiError(401, 'Not authorized, no token'));

  let payload;
  try { payload = verifyAccessToken(token); } catch (_) {
    return next(new ApiError(401, 'Not authorized, token failed'));
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        fullName: true,
        email: true,
        emailVerifiedAt: true,
        emailVerificationRequired: true,
        phoneNumber: true,
        role: true,
        isActive: true,
        authVersion: true,
        createdAt: true,
      },
    });

    if (!user) return next(new ApiError(401, 'User not found'));
    if (payload.ver !== user.authVersion) return next(new ApiError(401, 'Please sign in again'));
    if (user.isActive === false) return next(new ApiError(403, 'Your account has been disabled'));
    if (user.role === 'ADMIN' && (!hasOwnerFactor || !ownerOnly(user) || payload.mfa !== true)) {
      return next(new ApiError(401, 'Sign in with your authenticator code'));
    }

    req.user = user;
    req.tokenExpiresAt = payload.exp * 1000;
    res.setHeader('Cache-Control', 'no-store');
    return next();
  } catch (error) {
    return next(error);
  }
};

const adminOnly = (req, res, next) => {
  if (req.user?.role === 'ADMIN') return next();
  return next(new ApiError(403, 'Admin access required'));
};

const optionalAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) return next();

  let payload;
  try { payload = verifyAccessToken(token); } catch (_) {
    req.user = null;
    return next();
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        role: true,
        isActive: true,
        authVersion: true,
        createdAt: true,
      },
    });
    req.user = !user || user.isActive === false || payload.ver !== user.authVersion ? null : user;
    if (req.user?.role === 'ADMIN' && (!hasOwnerFactor || !ownerOnly(user) || payload.mfa !== true)) req.user = null;
  } catch (error) {
    return next(error);
  }

  return next();
};

const verifiedCustomer = (req, res, next) => {
  if (req.user?.emailVerificationRequired && !req.user.emailVerifiedAt) {
    return res.status(403).json({ code: 'EMAIL_VERIFICATION_REQUIRED', message: 'Verify your email before continuing.' });
  }
  next();
};

module.exports = { protect, adminOnly, optionalAuth, verifiedCustomer };
