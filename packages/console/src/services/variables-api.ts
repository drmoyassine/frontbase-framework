/**
 * The generated variables SDK uses the shared console API client.
 * Keep AppVariable as the UI type for responses that require a cast.
 */
import {
    variablesGetVariables,
    variablesCreateVariableEndpoint,
    variablesUpdateVariableEndpoint,
    variablesDeleteVariable,
} from '@/client';
import { AppVariable } from '@/types/builder';

export const getVariables = async (): Promise<AppVariable[]> => {
    const { data } = await variablesGetVariables({ throwOnError: true });
    return data as AppVariable[];
};

export const createVariable = async (
    variableData: Omit<AppVariable, 'id' | 'createdAt'>,
): Promise<AppVariable> => {
    const { data } = await variablesCreateVariableEndpoint({
        body: variableData,
        throwOnError: true,
    });
    return data as AppVariable;
};

export const updateVariable = async (
    variableId: string,
    variableData: Partial<AppVariable>,
): Promise<AppVariable> => {
    const { data } = await variablesUpdateVariableEndpoint({
        path: { variable_id: variableId },
        body: variableData,
        throwOnError: true,
    });
    return data as AppVariable;
};

export const deleteVariable = async (variableId: string): Promise<void> => {
    await variablesDeleteVariable({
        path: { variable_id: variableId },
        throwOnError: true,
    });
};
