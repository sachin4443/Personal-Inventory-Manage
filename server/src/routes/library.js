'use strict';
/* Reference Library: the 369 Numis price guides. Signed-in users read them (everyone, if Admin makes them public).
   GET /api/library              → the books
   GET /api/library/search?q=…   → pages that match, best first
   GET /api/library/:book/page/:n → the page picture (page 1 is the cover) */
const express = require('express');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { notFound, unauthorized } = require('../lib/errors');
const settings = require('../services/settings');
const library = require('../services/library');

module.exports = function libraryRoutes() {
  const r = express.Router();
  const gate = async (req) => {
    const lib = (await settings.get('library')) || {};
    if (lib.enabled === false) throw notFound('The Reference Library is not available.');
    if (!lib.public && !req.user) throw unauthorized('Sign in to read the price guides.');
    return lib;
  };
  r.get('/', h(async (req) => {
    const lib = await gate(req);
    return { books: library.books(), credit: library.CREDIT, public: !!lib.public };
  }));
  r.get('/search', h(async (req) => {
    await gate(req);
    const q = v.str(req.query.q, { max: 100 });
    const book = library.BOOKS.some((b) => b.id === req.query.book) ? req.query.book : undefined;
    return { results: q ? library.search(q, { book, limit: 20 }) : [] };
  }));
  r.get('/:book/contents', h(async (req) => {
    await gate(req);
    const c = library.contents(req.params.book);
    if (!c) throw notFound('No such book.');
    return { contents: c };
  }));
  r.get('/:book/page/:n', async (req, res, next) => {
    try {
      const lib = await gate(req);
      const f = library.pageFile(req.params.book, req.params.n);
      if (!f) throw notFound('No such page.');
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', `${lib.public ? 'public' : 'private'}, max-age=604800`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Robots-Tag', 'noindex');
      res.sendFile(f);
    } catch (e) { next(e); }
  });
  return r;
};
