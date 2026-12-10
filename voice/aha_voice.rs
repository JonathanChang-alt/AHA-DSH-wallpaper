use anyhow::{Context, Result, ensure};
use clap::{Parser, Subcommand};
use gpt_sovits_onnx_rs::{
    InferParams, LangId, OnnxSessionOptions, PostprocessParams, TTSModel, configure_onnx_sessions,
};
use hound::{SampleFormat, WavSpec, WavWriter};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
    time::Instant,
};

#[derive(Parser)]
struct Args {
    #[arg(long)]
    models: Option<PathBuf>,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    Prepare {
        #[arg(long)]
        voice: Voice,
        #[arg(long)]
        reference: PathBuf,
        #[arg(long)]
        transcript: String,
    },
    Speak {
        #[arg(long)]
        voice: Voice,
        #[arg(long)]
        text: String,
        #[arg(long)]
        output: PathBuf,
    },
    Serve {
        #[arg(long, default_value = "normal")]
        voice: Voice,
    },
}

#[derive(Clone, Copy, PartialEq, clap::ValueEnum, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Voice {
    Normal,
}

impl Voice {
    fn asset_dir(self) -> &'static str {
        match self {
            Self::Normal => "normal",
        }
    }
}

struct LoadedVoice {
    voice: Voice,
    model: TTSModel,
    infer: InferParams,
    postprocess: PostprocessParams,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Request {
    Load {
        voice: Voice,
    },
    Speak {
        voice: Voice,
        text: String,
        output: PathBuf,
    },
}

#[derive(Deserialize)]
struct Message {
    id: Value,
    #[serde(flatten)]
    request: Request,
}

impl LoadedVoice {
    fn load(models: &Path, voice: Voice) -> Result<Self> {
        let dir = models.join(voice.asset_dir());
        let mut model = TTSModel::from_cached_pro_bundle(&dir)?;
        model
            .restore_reference(&fs::read(dir.join("reference.json")).context("读取参考音特征")?)?;
        let infer = InferParams::from_file(dir.join("infer_params.json"))?;
        let postprocess = PostprocessParams {
            fragment_interval: 0.22,
            split_bucket: false,
        };
        Ok(Self {
            voice,
            model,
            infer,
            postprocess,
        })
    }

    fn speak(&mut self, text: &str, output: &Path) -> Result<Value> {
        let text = text.trim();
        ensure!(
            text.chars().any(char::is_alphanumeric),
            "请输入要朗读的正文"
        );
        ensure!(text.chars().count() <= 300, "每次最多朗读 300 个字符");
        let started = Instant::now();
        let (spec, samples) = self.model.synthesize_sync(
            text,
            self.infer.to_sampling_params(),
            LangId::Auto,
            self.postprocess,
        )?;
        ensure!(
            !samples.is_empty() && samples.iter().all(|sample| sample.is_finite()),
            "合成音频无效"
        );
        let pcm = WavSpec {
            bits_per_sample: 16,
            sample_format: SampleFormat::Int,
            ..spec
        };
        let mut writer = WavWriter::create(output, pcm)?;
        for &sample in &samples {
            writer.write_sample((sample.clamp(-1.0, 1.0) * i16::MAX as f32).round() as i16)?;
        }
        writer.finalize()?;
        Ok(json!({
            "voice": self.voice,
            "output": output,
            "elapsed_ms": started.elapsed().as_secs_f64() * 1000.,
            "audio_seconds": samples.len() as f64 / f64::from(spec.sample_rate),
        }))
    }
}

fn load_voice(models: &Path, loaded: &mut Option<LoadedVoice>, voice: Voice) -> Result<f64> {
    if loaded
        .as_ref()
        .is_some_and(|current| current.voice == voice)
    {
        return Ok(0.);
    }
    let started = Instant::now();
    drop(loaded.take());
    *loaded = Some(LoadedVoice::load(models, voice)?);
    Ok(started.elapsed().as_secs_f64() * 1000.)
}

fn run_request(models: &Path, loaded: &mut Option<LoadedVoice>, request: Request) -> Result<Value> {
    match request {
        Request::Load { voice } => {
            let load_ms = load_voice(models, loaded, voice)?;
            Ok(json!({ "voice": voice, "load_ms": load_ms }))
        }
        Request::Speak {
            voice,
            text,
            output,
        } => {
            let load_ms = load_voice(models, loaded, voice)?;
            let mut result = loaded
                .as_mut()
                .expect("voice is loaded")
                .speak(&text, &output)?;
            result["load_ms"] = json!(load_ms);
            Ok(result)
        }
    }
}

fn send(out: &mut impl Write, value: Value) -> Result<()> {
    serde_json::to_writer(&mut *out, &value)?;
    writeln!(out)?;
    out.flush()?;
    Ok(())
}

fn serve(models: &Path, voice: Voice) -> Result<()> {
    let mut loaded = None;
    let mut out = io::stdout().lock();
    let load_ms = load_voice(models, &mut loaded, voice)?;
    send(
        &mut out,
        json!({ "ready": true, "voice": voice, "load_ms": load_ms }),
    )?;
    for line in io::stdin().lock().lines() {
        let line = line?;
        let reply = match serde_json::from_str::<Message>(&line) {
            Ok(message) => match run_request(models, &mut loaded, message.request) {
                Ok(result) => json!({ "id": message.id, "ok": true, "result": result }),
                Err(error) => {
                    json!({ "id": message.id, "ok": false, "error": format!("{error:#}") })
                }
            },
            Err(error) => {
                json!({ "id": null, "ok": false, "error": format!("请求格式错误：{error}") })
            }
        };
        send(&mut out, reply)?;
    }
    Ok(())
}

fn main() -> Result<()> {
    env_logger::init();
    #[cfg(windows)]
    {
        let runtime = std::env::current_exe()?
            .parent()
            .context("找不到语音运行库目录")?
            .join("onnxruntime.dll");
        ort::init_from(&runtime).context("无法加载随包分发的 ONNX Runtime")?.commit();
    }
    configure_onnx_sessions(OnnxSessionOptions { spinning: false }).map_err(anyhow::Error::msg)?;
    let args = Args::parse();
    let models = match args.models {
        Some(path) => path,
        None => std::env::current_exe()?
            .parent()
            .context("找不到原型目录")?
            .join("models"),
    };
    match args.command {
        Command::Prepare {
            voice,
            reference,
            transcript,
        } => {
            let dir = models.join(voice.asset_dir());
            let mut model = TTSModel::from_bundle_lazy_reference(&dir)?;
            model.process_reference_sync(&reference, &transcript, LangId::Auto)?;
            fs::write(dir.join("reference.json"), model.encode_reference()?)?;
        }
        Command::Speak {
            voice,
            text,
            output,
        } => {
            let response = run_request(
                &models,
                &mut None,
                Request::Speak {
                    voice,
                    text,
                    output,
                },
            )?;
            send(&mut io::stdout().lock(), response)?;
        }
        Command::Serve { voice } => serve(&models, voice)?,
    }
    Ok(())
}
