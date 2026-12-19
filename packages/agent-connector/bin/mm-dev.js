#!/usr/bin/env node
require('../src/muzmesh/development').main(process.argv.slice(2)).catch(error => {
  console.error(error.status !== undefined ? 'Local command failed' : error.message);
  process.exitCode = 1;
});
