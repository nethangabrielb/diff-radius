import { arrange, type Topology } from "./layout";

self.onmessage = ({ data }: MessageEvent<Topology>) => {
  void arrange(data).then(
    (result) => self.postMessage(result),
    () => self.postMessage(null),
  );
};
