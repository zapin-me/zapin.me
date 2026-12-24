import type WebSocket from "ws";

type Props = {
  connect: () => WebSocket;
  onMessage: (message: WebSocket.RawData) => void;
  minDelayMs?: number;
  maxDelayMs?: number;
};

// Listens for Phoenixd payments and reconnects whenever the socket closes, a
// refused connection included. Without this, one Phoenixd restart would stop
// paid pins from ever being published until the backend is restarted too.
export const watchPayments = ({
  connect,
  onMessage,
  minDelayMs = 1000,
  maxDelayMs = 30000,
}: Props) => {
  let delay = minDelayMs;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let ws: WebSocket;

  const open = () => {
    ws = connect();
    ws.on("open", () => {
      delay = minDelayMs;
    });
    ws.on("message", onMessage);
    ws.on("close", () => {
      if (stopped) return;
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, maxDelayMs);
    });
  };

  open();

  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      ws.close();
    },
  };
};
