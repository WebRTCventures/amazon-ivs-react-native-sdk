---
"amazon-ivs-react-native-sdk": patch
---

Fix JS lifecycle and state handling in `IVSStageProvider` and `IVSStage`.

- The provider keeps working under React StrictMode and when its effects are re-created; before, its stage was disposed and it stopped receiving events.
- Disposing a stage while its `join` is pending no longer blocks every later `join`. The pending `join` rejects with `disposed`.
- A second `join` while another instance is still joining rejects with `stage-in-use`.
- A rejected `setMicrophoneEnabled`, `setCameraEnabled` or `setPublishEnabled` restores the previous value instead of the opposite of the requested one.
- A failed read during provider start-up no longer leaves later events unapplied.
