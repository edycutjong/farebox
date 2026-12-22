/** A lane on a network that blocks Nym: it never comes up. For the fail-closed test. */
process.on('disconnect', () => process.exit(0));
setInterval(() => {}, 1000);
