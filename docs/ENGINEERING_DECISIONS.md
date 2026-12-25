# Decisions to defend

| Decision | Reason | Cost and next check |
|---|---|---|
| Keep Express and PostgreSQL | The shared service layer can lock the same durable user row across transports. | Long transactions reduce throughput for one user. Check pool wait time under load. |
| Remote SDK inside the server | The judge and assistant exercise the same authenticated handlers. | Each call incurs HTTP and schema validation. Bounds limit the turn to six calls. |
| Parser plus optional interpretation | Consent, pricing and permissions remain auditable. No provider secret was available for this release. | Missing wording can require a clarification. Review each turn's actual mode before counting model success. |
| Structured filters and weighted ranking | Three thousand dishes fit bounded per-city filtering. Exclusion counts and ranking terms are explainable. | A larger catalogue needs SQL shortlisting, suitable indexes and query measurements. No embeddings or trained recommender. |
| Limited party planner | Up to two different mains and a shared dessert keep the combinations easy to inspect. | It cannot express arbitrary per-diner plans. Use group orders for separate profiles. |
| Purchase-time learning | A confirmed selection supplies a quick cold-start signal. Group selections remain separate. | Cancellations retain that signal, unlike an explicit reset. Tab-only feedback is intentionally temporary. |
| Server-sent events | Orders and chat primarily need a server-to-client stream. Authorization headers work with streaming fetch. | Reconnect from durable state. A response delta holds a complete message. Group views poll instead. |
| Native speech | Editable input works without a separate paid speech provider. | Browser-specific support and permission prompts. [Recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) has narrower support than [synthesis](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis). |
| One origin and a managed database | No separate proxy configuration, simpler cookies, no durable data on an ephemeral disk. | Free-tier cold starts remain the largest availability risk. |

## Interface references

The new ordering screen puts delivery context above the composer and keeps a bill beside the conversation on wide displays. Food browsing and filters use category and location conventions reviewed at [Swiggy](https://www.swiggy.com/), [Zomato](https://www.zomato.com/), [Uber Eats](https://www.ubereats.com/) and [DoorDash](https://www.doordash.com/). Search hierarchy, grouped navigation and compact actions drew on [Airbnb](https://www.airbnb.com/), [ChatGPT](https://chatgpt.com/), [Perplexity](https://www.perplexity.ai/) and [Linear](https://linear.app/). Some pages were client-rendered and premium Mobbin flows were unavailable. No third-party layouts or restaurant images were imported. The comparison gallery is in before/ and after/. For final HTTPS captures see release/.
