from fastapi import FastAPI
from pydantic import BaseModel, Field

from classifier import classifier

app = FastAPI(title='Anon toxicity classifier', docs_url=None, redoc_url=None)


class ClassifyRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@app.get('/health')
def health() -> dict[str, str]:
    return {'status': 'ok'}


@app.post('/classify')
def classify(request: ClassifyRequest) -> dict[str, float | bool]:
    return classifier.predict(request.text)
