// Mono PCM frames, approximately 20ms each. No recording or persistent buffer.
class InterviewCapture extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new Int16Array(Math.round(sampleRate/50));this.index=0;}
  process(inputs,outputs){
    const input=inputs[0]?.[0];if(input)for(const value of input){this.buffer[this.index++]=Math.round(Math.max(-1,Math.min(1,value))*32767);if(this.index===this.buffer.length){const frame=this.buffer;this.port.postMessage(frame.buffer,[frame.buffer]);this.buffer=new Int16Array(Math.round(sampleRate/50));this.index=0;}}
    // Output remains silent; the graph must be connected for capture processing.
    for(const output of outputs)for(const channel of output)channel.fill(0);
    return true;
  }
}
registerProcessor('interview-capture',InterviewCapture);
