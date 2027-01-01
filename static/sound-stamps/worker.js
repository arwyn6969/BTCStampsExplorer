import { convert } from "./convert.js";

self.onmessage = ({data}) => {
  try {
    const result = convert(data, progress => self.postMessage({progress}));
    self.postMessage(result, [result.audio.buffer]);
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
