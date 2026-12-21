/** Only explicit visitor-parameter failures get a client-error response. */
export class PublicationRequestError extends Error {
    constructor() { super('publication_params_invalid'); this.name = 'PublicationRequestError'; }
}
