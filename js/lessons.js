// Lessons for the Learn tab's Basics, Tactics, Checkmates and Endgames pages. Pure data and helpers, no DOM.
// Tactics and checkmates use puzzles of one theme from data/practice/ (Lichess puzzle themes).
// Basics: you play White and Black answers with a random move; goal says what finishes it (otherwise 3 moves). Endgames: win against the engine from a set position.

export const BASICS = [
  { id: 'b-pawn', emoji: '♙', name: 'The pawn', fen: '4k3/8/8/3p4/8/8/2P1P3/4K3 w - - 0 1', text: 'Pawns move straight forward one square, or two on their first move. They capture one square diagonally forward. Try moving these pawns and capturing the black one.' },
  { id: 'b-knight', emoji: '♘', name: 'The knight', fen: '4k3/8/8/8/3N4/8/8/4K3 w - - 0 1', text: 'The knight moves in an L: two squares one way, then one square to the side. It is the only piece that can jump over others.' },
  { id: 'b-bishop', emoji: '♗', name: 'The bishop', fen: '4k3/8/8/8/3B4/8/8/4K3 w - - 0 1', text: 'The bishop moves any distance diagonally. It stays on the same colour of square for the whole game.' },
  { id: 'b-rook', emoji: '♖', name: 'The rook', fen: '4k3/8/8/8/3R4/8/8/4K3 w - - 0 1', text: 'The rook moves any distance in a straight line: up, down, left or right.' },
  { id: 'b-queen', emoji: '♕', name: 'The queen', fen: '4k3/8/8/8/3Q4/8/8/4K3 w - - 0 1', text: 'The queen moves like a rook and a bishop together. She is your strongest piece, so keep her safe.' },
  { id: 'b-king', emoji: '♔', name: 'The king', fen: '4k3/8/8/8/3K4/8/8/8 w - - 0 1', text: 'The king moves one square in any direction. He can never move onto a square where he could be captured.' },
  { id: 'b-castle', emoji: '🏰', name: 'Castling', goal: 'castle', fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', text: 'Castling moves your king two squares toward a rook, and the rook jumps to the other side of the king. You can only castle if neither piece has moved, nothing is between them, and your king isn’t in check or passing through an attacked square. Drag the king two squares to try it.' },
  { id: 'b-promote', emoji: '👑', name: 'Promotion', goal: 'promote', fen: '4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', text: 'When a pawn reaches the last row it turns into a queen, rook, bishop or knight. Almost always pick a queen. Push the pawn to b8.' },
  { id: 'b-enpassant', emoji: '↘️', name: 'En passant', goal: 'enpassant', fen: '4k3/8/8/2pP4/8/8/8/4K3 w - c6 0 2', text: 'If a pawn moves two squares and lands right beside your pawn, you may capture it as if it had moved only one. You must do it straight away. Capture the c5 pawn by moving to c6.' },
  { id: 'b-check', emoji: '⚠️', name: 'Check, checkmate and stalemate', goal: 'mate', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', text: 'Check means the king is attacked, and the player must get out of it. Checkmate is check with no way out, and it wins the game. Stalemate is when the player to move isn’t in check but has no legal move: that’s a draw. Find the checkmate here (Ra8).' },
];

export const TACTICS = [
  { id: 't-hanging', theme: 'hangingPiece', emoji: '🎁', name: 'Free pieces', text: 'Before every move, ask: is anything left unguarded? A piece nobody defends can be taken for free. Win the loose piece in each puzzle.' },
  { id: 't-fork', theme: 'fork', emoji: '🍴', name: 'Forks', text: 'A fork is one piece attacking two things at once. Your opponent can only save one of them. Knights and queens are great at forking.' },
  { id: 't-pin', theme: 'pin', emoji: '📌', name: 'Pins', text: 'A pin attacks a piece that can’t move away, because something more valuable is behind it. Pinned pieces are easy targets.' },
  { id: 't-skewer', theme: 'skewer', emoji: '🍢', name: 'Skewers', text: 'A skewer is a pin the other way round: you attack a valuable piece, it moves away, and you take the piece behind it.' },
  { id: 't-discovered', theme: 'discoveredAttack', emoji: '🎭', name: 'Discovered attacks', text: 'Move one piece out of the way to uncover an attack by another piece behind it. Now two of your pieces attack at once.' },
  { id: 't-double', theme: 'doubleCheck', emoji: '⚡', name: 'Double check', text: 'A discovered attack where both pieces give check. The king has to move, because nothing can block or capture two checkers.' },
  { id: 't-deflect', theme: 'deflection', emoji: '↪️', name: 'Deflection', text: 'Lure a defender away from the piece or square it protects, then take advantage of what it left behind.' },
  { id: 't-attract', theme: 'attraction', emoji: '🧲', name: 'Attraction', text: 'Force an enemy piece, often the king, onto a bad square, usually with a sacrifice, so you can attack it there.' },
  { id: 't-defender', theme: 'capturingDefender', emoji: '🛡️', name: 'Remove the defender', text: 'If a piece is only safe because something defends it, capture the defender first.' },
  { id: 't-intermezzo', theme: 'intermezzo', emoji: '⏸️', name: 'In-between moves', text: 'Instead of the move everyone expects, like a recapture, first play a stronger move such as a check. Then take back.' },
  { id: 't-promote', theme: 'promotion', emoji: '👑', name: 'Promote a pawn', text: 'A pawn close to the last row can be worth a whole queen. Find the way to get it through.' },
  { id: 't-sacrifice', theme: 'sacrifice', emoji: '🔥', name: 'Sacrifices', text: 'Give up material on purpose to get something bigger: a mating attack, or more material back.' },
];

export const MATES = [
  { id: 'm-1', theme: 'mateIn1', emoji: '1️⃣', name: 'Mate in 1', text: 'Look at every check you can give. One of them ends the game.' },
  { id: 'm-back', theme: 'backRankMate', emoji: '🧱', name: 'Back-rank mate', text: 'A king stuck behind its own pawns on the back row can be mated by a rook or queen landing on that row.' },
  { id: 'm-2', theme: 'mateIn2', emoji: '2️⃣', name: 'Mate in 2', text: 'Your first move forces the reply, and your second move is checkmate. Start with checks and captures.' },
  { id: 'm-smother', theme: 'smotheredMate', emoji: '🐴', name: 'Smothered mate', text: 'A knight mates a king that is boxed in by its own pieces. Often the queen is sacrificed first to block the last square.' },
  { id: 'm-opera', theme: 'operaMate', emoji: '🎭', name: 'Opera mate', text: 'A rook mates on the back row while a bishop guards the escape square. Morphy played it at the opera in 1858.' },
  { id: 'm-epaulette', theme: 'epauletteMate', emoji: '🎖️', name: 'Epaulette mate', text: 'The king is blocked on both sides by its own pieces, like the shoulder pads on a uniform, and mated from the front.' },
  { id: 'm-pillsbury', theme: 'pillsburysMate', emoji: '🗼', name: 'Pillsbury’s mate', text: 'A rook mates down the open file while a bishop on the long diagonal covers the king’s escape.' },
  { id: 'm-3', theme: 'mateIn3', emoji: '3️⃣', name: 'Mate in 3', text: 'A longer forced mate. Keep giving checks that leave the king fewer squares each time.' },
];

// Win from these positions against the engine. goal: 'mate' or 'promote'; moves: how many of your moves you get.
export const ENDGAMES = [
  { id: 'e-kq', emoji: '♕', name: 'King and queen vs king', fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1', goal: 'mate', moves: 25, text: 'Use the queen to box the king in, a knight’s move away from it, shrinking the box step by step. Bring your king up to help. Watch out for stalemate!' },
  { id: 'e-rr', emoji: '🪜', name: 'Two rooks: the ladder', fen: '8/8/3k4/8/8/8/8/R3K2R w - - 0 1', goal: 'mate', moves: 12, text: 'One rook cuts off a row, the other checks on the next row. Take turns, like climbing a ladder, until the king reaches the edge.' },
  { id: 'e-kr', emoji: '♖', name: 'King and rook vs king', fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1', goal: 'mate', moves: 35, text: 'Cut the king off with the rook, then walk your king toward it. Force it to the edge, then mate with the rook on the edge row.' },
  { id: 'e-pawn', emoji: '♙', name: 'Pawn ending: the opposition', fen: '4k3/8/8/8/8/4K3/4P3/8 w - - 0 1', goal: 'promote', moves: 20, text: 'Your king leads the pawn, not the other way round. Get your king in front of the pawn and face the enemy king with one square between them (the opposition) so it has to step aside. Push the pawn too early and it’s a draw.' },
  { id: 'e-queen-pawn', emoji: '🏃', name: 'Race to promote', fen: '8/7k/8/8/8/8/1P6/1K6 w - - 0 1', goal: 'promote', moves: 12, text: 'Draw a square from your pawn to the last row. If the enemy king can’t step into that square, it can never catch the pawn. Here it can’t, so push!' },
];

// n puzzles of a theme for a lesson, spread from easy to harder (up to about 1600), easiest first.
export function lessonPuzzles(lists, theme, n = 5) {
  const all = lists.flat().filter(p => p.themes.includes(theme) && p.rating < 1600).sort((a, b) => a.rating - b.rating);
  if (all.length <= n) return all;
  return Array.from({ length: n }, (_, k) => all[Math.round((k * (all.length - 1)) / (n - 1))]);
}

