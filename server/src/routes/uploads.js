const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const router = require('express').Router();
const config = require('../config');
const { HttpError } = require('../errors');

fs.mkdirSync(config.uploadDir, { recursive: true });

// Only these file types are allowed. HTML and SVG are blocked on purpose:
// they can contain scripts that would run on our site.
const ALLOWED = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    // Random file names: users can't overwrite or guess each other's files.
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + ALLOWED[file.mimetype]),
  }),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (req, file, cb) =>
    ALLOWED[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'This file type is not allowed.')),
});

// POST /api/uploads  (multipart form, field name "file")
router.post('/', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return next(new HttpError(400, `Files can be at most ${config.maxUploadBytes / 1024 / 1024} MB.`));
    }
    if (err) return next(err);
    if (!req.file) return next(new HttpError(400, 'No file uploaded.'));
    res.status(201).json({
      attachment: {
        url: `/uploads/${req.file.filename}`,
        name: path.basename(req.file.originalname).slice(0, 200),
        type: req.file.mimetype,
        size: req.file.size,
      },
    });
  });
});

module.exports = { router, uploadDir: config.uploadDir };
