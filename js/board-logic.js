/* BoardHub shared board logic (no DOM).
   Used by index.html and by tests.html, so both run exactly the same code.
   All helpers are side-aware so White (side 1) and Black (side 2) are handled the same way. */
(function (root) {
  "use strict";

  const PIECE_VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

  function otherSide(side) {
    return side === 1 ? 2 : 1;
  }

  function sideToColor(side) {
    return side === 1 ? "w" : "b";
  }

  function colorToSide(color) {
    return color === "w" ? 1 : 2;
  }

  function rcToSquare(r, c) {
    return String.fromCharCode(97 + c) + (8 - r);
  }

  function squareToRC(square) {
    return { r: 8 - Number(String(square)[1]), c: String(square).charCodeAt(0) - 97 };
  }

  /* Row/column order used to draw the board for a given side.
     Side 2 (Black) is turned 180 degrees: h1 is top-left, a8 is bottom-right. */
  function boardLayout(side) {
    const ascending = [0, 1, 2, 3, 4, 5, 6, 7];
    const descending = [7, 6, 5, 4, 3, 2, 1, 0];
    return side === 2
      ? { rows: descending, cols: descending }
      : { rows: ascending, cols: ascending };
  }

  /* Square name of the cell at render position (ri, ci) for a side. */
  function layoutSquare(side, ri, ci) {
    const layout = boardLayout(side);
    return rcToSquare(layout.rows[ri], layout.cols[ci]);
  }

  function formatClock(sec, baseTime) {
    if (baseTime === 0) return "--:--";
    const safe = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  /* Which clock value belongs to the top strip and which to the bottom strip. */
  function clockView(clocks, side) {
    const opp = otherSide(side);
    return { top: clocks[opp], bottom: clocks[side], topSide: opp, bottomSide: side };
  }

  /* Move log rows: 1. white black / 2. white black ... */
  function moveLogRows(moveLog) {
    const rows = [];
    for (let i = 0; i < moveLog.length; i += 2) {
      rows.push({ num: Math.floor(i / 2) + 1, white: moveLog[i], black: moveLog[i + 1] || "" });
    }
    return rows;
  }

  /* ---- Simple chess engine used when Stockfish is not available ----
     Scores are always from White's point of view (positive = good for White). */

  const PST_PAWN = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5, 5, 10, 25, 25, 10, 5, 5],
    [0, 0, 0, 20, 20, 0, 0, 0],
    [5, -5, -10, 0, 0, -10, -5, 5],
    [5, 10, 10, -20, -20, 10, 10, 5],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ];

  function evaluatePosition(chess) {
    if (chess.in_checkmate()) return chess.turn() === "w" ? -99999 : 99999;
    if (chess.in_draw()) return 0;
    let total = 0;
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        let v = PIECE_VAL[piece.type];
        if (piece.type === "p") v += piece.color === "w" ? PST_PAWN[r][c] : PST_PAWN[7 - r][c];
        else if (r >= 2 && r <= 5 && c >= 2 && c <= 5) v += 15;
        total += piece.color === "w" ? v : -v;
      }
    }
    return total;
  }

  function minimax(chess, depth, alpha, beta, isMax) {
    if (depth === 0 || chess.game_over()) return evaluatePosition(chess);
    const moves = chess.moves({ verbose: true });
    if (isMax) {
      let best = -Infinity;
      for (const m of moves) {
        chess.move(m);
        best = Math.max(best, minimax(chess, depth - 1, alpha, beta, false));
        chess.undo();
        alpha = Math.max(alpha, best);
        if (beta <= alpha) break;
      }
      return best;
    }
    let best = Infinity;
    for (const m of moves) {
      chess.move(m);
      best = Math.min(best, minimax(chess, depth - 1, alpha, beta, true));
      chess.undo();
      beta = Math.min(beta, best);
      if (beta <= alpha) break;
    }
    return best;
  }

  /* ---- One legality rule for the dots, the bot and every applied move ----
     A move is legal only when the mover's own king is not attacked afterwards.
     The check plays the move on a copy, then asks the same board with the mover
     to move again, so in_check() answers "is MY king attacked?". The castling and
     en passant fields are cleared for that question, they cannot change attacks. */
  function leavesKingAttacked(chess, move) {
    // The chess.js build from the CDN is global, so the probe uses it directly.
    const Ctor = root.Chess;
    if (!Ctor) return false;
    const probe = new Ctor();
    if (!probe.load(chess.fen())) return false;
    const side = probe.turn();
    if (!probe.move({ from: move.from, to: move.to, promotion: move.promotion })) return false;
    const fields = probe.fen().split(" ");
    fields[1] = side;
    fields[2] = "-";
    fields[3] = "-";
    const check = new Ctor();
    if (!check.load(fields.join(" "))) return false;
    return check.in_check();
  }

  /* Every legal move for the side to move, with the rule above applied. */
  function legalMoves(chess) {
    return chess.moves({ verbose: true }).filter((m) => !leavesKingAttacked(chess, m));
  }

  /* Legal moves from one square, for the move dots. Same rule for White and Black. */
  function legalMovesFrom(chess, square) {
    return legalMoves(chess).filter((m) => m.from === square);
  }

  /* Best candidate moves for one side. Black minimises the White score, White maximises it. */
  function rankBotMoves(chess, side, depth) {
    const moves = legalMoves(chess);
    if (!moves.length) return [];
    const maximize = sideToColor(side) === "w";
    let bestScore = maximize ? -Infinity : Infinity;
    let best = [];
    for (const m of moves) {
      chess.move(m);
      const score = minimax(chess, depth - 1, -Infinity, Infinity, !maximize);
      chess.undo();
      if ((maximize && score > bestScore) || (!maximize && score < bestScore)) {
        bestScore = score;
        best = [m];
      } else if (score === bestScore) {
        best.push(m);
      }
    }
    return best.map((m) => ({ from: m.from, to: m.to, promotion: m.promotion, san: m.san }));
  }

  const BoardHubLogic = {
    PIECE_VAL,
    otherSide,
    sideToColor,
    colorToSide,
    rcToSquare,
    squareToRC,
    boardLayout,
    layoutSquare,
    formatClock,
    clockView,
    moveLogRows,
    evaluatePosition,
    leavesKingAttacked,
    legalMoves,
    legalMovesFrom,
    rankBotMoves
  };

  root.BoardHubLogic = BoardHubLogic;
  if (typeof module !== "undefined" && module.exports) module.exports = BoardHubLogic;
})(typeof globalThis !== "undefined" ? globalThis : window);
