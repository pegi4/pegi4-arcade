-- 129 trophies since the Ascension Trials update (src/game/achievements.ts).
update private.boards set hard_max = 129 where game = 'back-stack' and board = 'trophies';
